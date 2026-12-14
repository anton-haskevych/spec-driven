import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ideaQuestion, type IdeaText } from "../../backlog/idea-intent";
import { ideaCandidates } from "../../backlog/idea-candidates";
import { ideaCardEdit, registeredIdeaWriter, type IdeaCard } from "../../cards/idea";
import { pinnedCardProblem } from "../../cards/intents";
import { isCardId } from "../../cards/paths";
import { originOf } from "../../cards/read";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { isoTimestamp } from "../../core/schedule";
import { loadSettings } from "../../playbook/settings";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { sessionDocPath } from "../../sessions/session-doc";
import { bindBoardInvocation, boardWriterSelection } from "./board-invocation";
import { sourceTarget } from "./card-source-preview";
import { clearQueue } from "./field-request-guard";
import type { RestartCatalogs } from "./installed-restart";
import { readEntry } from "./managed-entry-intent";
import { runPairedCard } from "./paired-cards";

const hold = { ok: false, reason: "Check the registered writer, original idea and current board. Preserve any unconfirmed attempt." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

type Request = IdeaText | { id: string; brief: string; version: string };

export function parseIdeaCardRequest(argv: readonly string[]): Request | undefined {
  if (argv[0] !== "card" || argv.some(arg => typeof arg !== "string" || !arg.isWellFormed() || arg.includes("\0"))) return;
  const [, command, name, field, value, flag, last] = argv;
  if (argv.length !== 7 || name === undefined || value === undefined || !last) return;
  if (command === "add" && field === "--quote" && flag === "--commitment" && last === "idea")
    return { title: name, quote: value };
  if (command === "prep" && isCardId(name) && field === "--brief" && value.trim() && flag === "--at-tip" && fullCommit(last))
    return { id: name, brief: value, version: last };
}

async function context(request: Request, readers?: RestartCatalogs) {
  const bound = await bindBoardInvocation("question", readers);
  if (!bound) return;
  const { active, git, pin, input, common, holder, cwd } = bound;
  const text = "id" in request ? "prep " + request.id : "idea " + request.quote;
  if (!active.matchesRequest(text) || active.selectionId !== active.originalTurn || !clearQueue(common)) return;
  const writer = await boardWriterSelection(bound);
  if (!writer || input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return;
  const base = { ...writer.selection, common, holder, executionPath: input.executionPath };
  const actor = { ref: base.own, host: holder.host };
  const facts = { ...actor, who: holder.user, branch: pin.branch.slice("refs/heads/".length), tree: treeFolder(git, cwd) };
  const port = gitRecordPort(git);
  const current = () => {
    const settings = loadSettings(cwd);
    return settings.board.record && settings.docs === "main" && bound.current() && clearQueue(common);
  };
  if (!port || !current()) return;
  const tip = port.fetchTip();
  if (tip.kind !== "at") return;
  const view = openRecordView(port, tip);
  if (!view.ok || !registeredIdeaWriter(view.value, facts) || !(await active.refresh()).ok || !current()) return;
  return { bound, actor, base, facts, port, current, tip, view: view.value, generation: writer.generation };
}

type Context = NonNullable<Awaited<ReturnType<typeof context>>>;

function savedBrief(ctx: Context, request: Extract<Request, { id: string }>) {
  const { base, generation, bound: { git, pin }, view, tip, port } = ctx;
  const { id, brief, version } = request;
  const target = sourceTarget({ base, generation, git, pin }, { card: id }, view);
  const origin = originOf(view, id);
  if (!target || !origin || target.card.commitment !== "idea" || target.card.status !== "open"
    || target.card.coveredBy.length || version !== tip.sha || pinnedCardProblem(view, id, target.cardVersion, tip.sha)
    || !isDeepStrictEqual(port.fetchTip(), tip) || !ctx.current()) return hold;
  return { ok: true, value: { kind: "idea-brief", id, version, title: target.card.title, origin,
    brief: brief + "\n\n## Original idea\n\n" + origin.quote + "\n",
    message: "Review this draft before research. No plan, coverage or card changes." } } as const;
}

function exactChild(ctx: Context, view: RecordView, operation: IdeaCard, sha: string) {
  const { actor, facts, bound: { git }, port } = ctx;
  const child = openRecordView(port, { kind: "at", sha });
  const info = git.out(["--no-replace-objects", "show", "--no-show-signature", "--no-notes", "-s", "--format=%P%x00%an%x00%cn", sha, "--"]);
  const edit = ideaCardEdit(view, operation, actor);
  if (!child.ok || !info.ok || info.value !== [operation.expectedTip, facts.who, facts.who].join("\0")
    || !("ops" in edit) || !registeredIdeaWriter(child.value, facts)) return;
  const stamp = sessionDocPath(actor.ref);
  const intended = [...view.paths(), ...edit.ops.map(op => op.path)].sort();
  if (!isDeepStrictEqual(intended, child.value.paths()) || child.value.version(stamp) === view.version(stamp)
    || !view.paths().every(path => path === stamp || view.version(path) === child.value.version(path))
    || !edit.ops.every(op => op.op === "create" && isDeepStrictEqual(child.value.doc(op.path), op.doc))) return;
  return edit.line;
}

function attempt(ctx: Context, request: IdeaText) {
  const { bound, base, generation, tip, port, current } = ctx;
  const file = bound.file + ".idea";
  const identity = digest([bound.pin, base, request, generation]);
  const encode = (parent: string, at: string, sha: string) => JSON.stringify({
    parent, at, sha, fingerprint: digest([identity, parent, at, sha]),
  });
  const saved = readEntry(file);
  const row = parseJson(saved ?? "");
  const at = isoTimestamp(new Date());
  const operation = { action: "card-idea", generation, ...request, expectedTip: tip.sha, turn: bound.pin.originalTurn, at } as const;
  const reserveIdea = (sha: string) => current() && !!exactChild(ctx, ctx.view, operation, sha)
    && createExclusive(file, encode(tip.sha, at, sha), crypto.randomUUID()) && current();
  if (saved === undefined) return { operation, reserveIdea };
  if (!isRecord(row) || typeof row.parent !== "string" || !fullCommit(row.parent) || typeof row.at !== "string"
    || saved !== encode(row.parent, row.at, tip.sha)) return;
  const prior = openRecordView(port, { kind: "at", sha: row.parent });
  const line = prior.ok && exactChild(ctx, prior.value, { ...operation, at: row.at, expectedTip: row.parent }, tip.sha);
  if (line && isDeepStrictEqual(port.fetchTip(), tip) && current()) return { line };
}

export async function requestIdeaCard(request: Request, readers?: RestartCatalogs) {
  const ctx = await context(request, readers);
  if (!ctx) return hold;
  if ("id" in request) return savedBrief(ctx, request);
  const { bound, base, current, port } = ctx;
  const question = ideaQuestion(request, ideaCandidates(bound.cwd));
  if (question) return { ok: false, reason: question } as const;
  const pending = attempt(ctx, request);
  if (!pending) return hold;
  if (pending.line) return { ok: true, value: { kind: "landed", sha: ctx.tip.sha, notes: [pending.line] } } as const;
  const { operation, reserveIdea } = pending;
  if (!operation || !reserveIdea) return hold;
  const result = await runPairedCard(bound.input, operation, async scope => {
    if (!isDeepStrictEqual(scope, { ...base, operation, prior: null }) || !(await bound.active.refresh()).ok || !current()) return hold;
    return { ok: true, value: true };
  }, { ...bound.deps, reserveIdea });
  if (!result.ok) return result;
  if (result.value.kind !== "landed" || !isDeepStrictEqual(result.attemptedBy, ctx.actor)
    || !isDeepStrictEqual(port.fetchTip(), { kind: "at", sha: result.value.sha }) || !current()) return hold;
  return { ok: true, value: result.value } as const;
}
