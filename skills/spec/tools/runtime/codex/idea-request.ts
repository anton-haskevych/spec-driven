import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { ideaCandidates } from "../../backlog/idea-candidates";
import { ideaQuestion } from "../../backlog/idea-intent";
import { fullCommit } from "../../core/commit";
import { parseJson } from "../../core/json";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { sessionKey } from "../identity";
import { planningRefusal } from "../planning";
import { pilotCommandRefusal } from "../workflow-capabilities";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate, type CandidateAssets } from "./candidate";
import { codexIdentity, runCodexEntry, type CodexEntryDeps } from "./entry";
import type { CodexInstallationReader } from "./installation";
import { parseIdeaInvocation } from "./invocation";
import { readEntry } from "./managed-entry-intent";
import { pendingPickup, pickupFile, serializePilotWrite } from "./pickup-state";
import { overlap, proposal, savedIdea } from "./idea-source";
import { cleanBase, commitPlanningFiles, ideaEdit, ideaPaths } from "./planning-entry-local";
import type { PlanningScope } from "./planning-evidence";
import { localRunner } from "./planning-publication-git";
import { localDaemon, probeCodex } from "./probe";
import { connectReadOnly } from "./transport";
import { socketInstance } from "./writer-instance";

type IdeaPilot = { cwd: string; legacyProjectDir: string; root: string; revision: string };
type Controller = { catalog: CodexInstallationReader; keywords: string; paths: string[] };
const stale = { ok: false, reason: "Cannot verify the local idea, current request or saved evidence. Preserve the pilot." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function ideaReceipt(file: string, scope: PlanningScope, turn: string) {
  return file + ".idea-" + digest([sessionKey(scope.author), turn]);
}

type Checkout = NonNullable<ReturnType<typeof checkout>>;

type Context = NonNullable<Awaited<ReturnType<typeof bindIdea>>>;

function promotionPin(scope: PlanningScope, endpoint: string, state: { base: Checkout; source: Checkout; turn: string }) {
  return "captured " + digest([sessionKey(scope.author), scope.cwd, scope.original, scope.spec, scope.root,
    scope.revision, endpoint, socketInstance(endpoint), state.base, state.source, state.turn]);
}

export function capturedIdea(file: string, scope: PlanningScope,
  selected: { endpoint: string; head: string; prior: readonly string[]; turn: string; message: string }) {
  const { endpoint, head, prior, turn } = selected;
  const checkoutState = checkout(scope.cwd);
  const source = checkout(scope.original);
  if (!checkoutState || !source) return false;
  const base = { ...checkoutState, head };
  const pin = (id: string) => promotionPin(scope, endpoint, { base, source, turn: id });
  const receipt = (id: string) => readEntry(ideaReceipt(file, scope, id));
  const direct = receipt(turn);
  const previous = prior.at(-1);
  if (direct === undefined && prior.length === 2 && receipt(prior[0]!) === pin(previous!)) return true;
  const selectedTurn = direct === undefined ? previous : turn;
  if (!selectedTurn) return false;
  const saved = parseJson(receipt(selectedTurn) ?? "");
  return isRecord(saved) && saved.promotion === pin(selectedTurn)
    && (direct === undefined || saved.message === selected.message)
    && saved.action === (direct === undefined ? "capture" : "resume-idea");
}

// Refuse even a local transport if a remote appears during native discovery.
const runner = localRunner({
  run: (args, options) => systemRunner.run(args, { ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "" } }),
});

function openTurn(thread: Record<string, unknown>) {
  const turn = Array.isArray(thread.turns) && thread.turns.at(-1);
  return isRecord(turn) && Array.isArray(turn.items) && turn.items.every(item =>
    isRecord(item) && !(item.type === "agentMessage" && item.phase === "final_answer"));
}

function checkout(path: string) {
  const git = gitAt(path, runner);
  const remote = git.run(["remote"]);
  if (remote.code || remote.stderr || remote.stdout || realpathSync(path) !== path) return;
  const common = gitCommonDir(git);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!common.ok || realpathSync(common.value) !== join(path, ".git")
    || !head.ok || !fullCommit(head.value) || !branch.ok || !branch.value.startsWith("refs/heads/")) return;
  const { dev, ino } = statSync(common.value, { bigint: true });
  return { head: head.value, branch: branch.value, dev: String(dev), ino: String(ino) };
}

function ideaHost(assets: CandidateAssets, endpoint: string): CodexEntryDeps {
  const now = () => new Date().toISOString();
  return {
    assets, env: process.env, now, runner, checkPlanning: planningRefusal,
    async observe(query) {
      const native = await probeCodex(query, { runner: systemAsyncRunner, connect: connectReadOnly, observedAt: now() });
      const actor = native.snapshot.sessions.find(s => s.ref.id === query.threadId);
      if (native.endpoint !== endpoint || actor?.status !== "busy" || actor.attention || actor.parent) throw Error(stale.reason);
      return native;
    },
  };
}

type IdeaInput = NonNullable<ReturnType<typeof parseIdeaInvocation>>;
type ResumeInput = Pick<IdeaInput, "spec" | "stage" | "skill" | "text"> & { action: "resume-idea" };

// Only an assigned, origin-free pilot may use this adapter. The controller supplies
// the scope independently of the skill invocation. No public dispatch or launch.
export async function runIdeaRequest(pilot: IdeaPilot, argv: readonly string[], controller?: Controller): Promise<Result<string>> {
  try {
    const { legacyProjectDir: original, root, revision } = pilot;
    if (!Array.isArray(argv)
      || argv.some(arg => typeof arg !== "string" || !arg.isWellFormed() || arg.includes("\0"))) return stale;
    const input = parseIdeaInvocation(argv, root);
    if (!input || input.legacyProjectDir !== original || input.revision !== revision) return stale;
    return await decideIdea(pilot, input, controller);
  } catch { return stale; }
}

export function resumeIdeaRequest(pilot: IdeaPilot, spec: string, controller: Controller) {
  return decideIdea(pilot, { action: "resume-idea", spec, stage: "question", text: "prep " + spec,
    skill: join(pilot.root, "skills/spec/SKILL.md") }, controller);
}

async function bindIdea(pilot: IdeaPilot, input: IdeaInput | ResumeInput, controller?: Controller) {
  const { cwd, legacyProjectDir: original, root, revision } = pilot;
  const { stage, text, spec, skill } = input;
  if (process.env.CODEX_HOME || cwd !== realpathSync(process.cwd())) return;
  const mode = input.action === "resume-idea" ? "prep" : "idea";
  if (pilotCommandRefusal(["context", mode, spec], { kind: "local-pilot", mode, spec })) return;
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok || assets.value.root !== root || assets.value.revision !== revision) return;
  const base = checkout(cwd);
  const source = checkout(original);
  const git = gitAt(cwd, runner);
  if (!base || !source || !git.out(["merge-base", "--is-ancestor", source.head, base.head]).ok) return;
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return;
  const endpoint = daemon.value.socketPath;
  const socket = socketInstance(endpoint);
  const deps = ideaHost(assets.value, endpoint);
  const own = codexIdentity(revision, deps);
  if (!own.ok) return;
  const scope: PlanningScope = { cwd, original, root, revision, spec, author: own.value };
  const selected = await captureRestartCodex({ cwd, revision, expectedOwn: scope.author }, stage, controller?.catalog, undefined, openTurn);
  if (!selected.ok || selected.value.executionPath !== skill || !selected.value.matchesRequest(text)) return;
  const active = selected.value;
  const file = pickupFile(cwd, runner);
  const current = () => cwd === realpathSync(process.cwd()) && isDeepStrictEqual(socketInstance(endpoint), socket)
    && isDeepStrictEqual(checkout(cwd), base)
    && isDeepStrictEqual(checkout(original), source) && !pendingPickup(file)
    && !existsSync(join(original, "docs/specs", spec)) && !existsSync(join(cwd, "docs/specs", spec))
    && cleanBase(gitAt(original, runner), { ...scope, cwd: original }, source.head);
  const verify = async (staged: boolean) => {
    if (!current()) return stale;
    const read = await runCodexEntry({ cwd, legacyProjectDir: original, revision, skill,
      request: { mode, name: spec }, command: staged ? ["doctor", spec] : undefined }, deps);
    if (!read.ok) return read;
    if (staged && !/\n\ndoctor: (clean \(1 idea\)|0 errors, )/.test(read.value)) return stale;
    return (await active.refresh()).ok && current() ? read : stale;
  };
  return { base, source, git, active, scope, endpoint, file, verify };
}

async function saveOrSelectIdea(ctx: Context, input: IdeaInput | ResumeInput, controller?: Controller): Promise<Result<string>> {
  const { base, scope, source, active, git, file, verify, endpoint } = ctx;
  const turn = active.originalTurn;
  const receipt = ideaReceipt(file, scope, turn);
  const evidence = overlap(scope, controller);
  if (evidence === undefined || input.stage === "reply") return stale;
  const refreshed = await active.refresh();
  if (!refreshed.ok) return stale;
  const native = refreshed.value.receipts[0];
  if (!native || native.kind !== "codex-skill" || !("observed" in native)) return stale;
  const message = native.observed.messageId;
  const intent = digest([active.binding, scope, input, controller?.keywords, controller?.paths]);
  const encode = (head: string) => JSON.stringify({ action: input.action, intent, message,
    promotion: promotionPin(scope, endpoint, { base: { ...base, head }, source, turn }) });
  const existing = readEntry(receipt);
  const path = ideaPaths(scope.spec).open;
  const saved = (head: string) => "Saved " + path + " locally at " + head + ". Publication pending.";
  if (existing !== undefined && existing !== encode(base.head)) return stale;
  if (input.action === "resume-idea") {
    const open = savedIdea(scope, git, base.head);
    if (!open || !(await verify(false)).ok || !cleanBase(git, scope, base.head)
      || !isDeepStrictEqual(open, savedIdea(scope, git, base.head))
      || (existing === undefined && !createExclusive(receipt, encode(base.head), crypto.randomUUID()))) return stale;
    return { ok: true, value: [evidence, "Use " + path + " at " + base.head + " for the brief in this turn.", open.detail].join("\n") };
  }
  if (input.action !== "capture" || !input.title) return stale;
  const { title, quote } = input;
  if (existing !== undefined) {
    const open = savedIdea(scope, git, base.head);
    return open?.detail === ["---", "title: " + JSON.stringify(title), "---", quote, ""].join("\n") ? { ok: true, value: saved(base.head) } : stale;
  }
  const duplicates = [scope.cwd, scope.original].flatMap(ideaCandidates);
  const question = ideaQuestion({ title, quote }, duplicates);
  if (question) return { ok: false, reason: question };
  const edit = ideaEdit(scope, quote, title);
  if (!edit) return { ok: false, reason: "Which open idea or new destination should I use? Preserve existing work." };
  const committed = await commitPlanningFiles(scope, runner, base.head, [edit], async (staged, next) => {
    const check = await verify(staged);
    if (!check.ok) return check;
    return (staged ? readEntry(receipt) === encode(next) : createExclusive(receipt, encode(next), crypto.randomUUID())) ? check : stale;
  });
  if (!committed.ok) return committed;
  return { ok: true, value: evidence + "\n" + saved(committed.value) };
}

async function confirmIdeaChange(ctx: Context, input: IdeaInput): Promise<Result<string>> {
  const { base, source, active, scope, file, verify } = ctx;
  const edit = proposal(scope, input);
  if (!edit) return stale;
  const receipt = ideaReceipt(file, scope, active.originalTurn);
  const pin = digest([scope, active.binding, base, source, edit.binding]);
  const answer = input.action === "append" ? "Add it to this idea" : input.action === "drop" ? "Drop this idea" : "Close this idea";
  const question = [edit.question, edit.detail, "Local commit only. " + answer + "?"].join("\n\n");
  if (input.stage === "question")
    return createExclusive(receipt, pin, crypto.randomUUID()) ? { ok: true, value: question } : stale;
  if (!active.matchesQuestion(question) || !active.matchesAnswer(answer) || readEntry(receipt) !== pin) return stale;
  const spent = "spent " + pin;
  const committed = await commitPlanningFiles(scope, runner, base.head, edit.edits, async staged => {
    const check = await verify(staged);
    if (!check.ok) return check;
    return (staged ? readEntry(receipt) === spent : changeIfUnchanged(receipt, pin, spent)) ? check : stale;
  });
  if (!committed.ok) return committed;
  return { ok: true, value: "Saved " + edit.path + " locally at " + committed.value + ". Publication pending." };
}

async function decideIdea(pilot: IdeaPilot, input: IdeaInput | ResumeInput, controller?: Controller): Promise<Result<string>> {
  try {
    const ctx = await bindIdea(pilot, input, controller);
    if (!ctx) return stale;
    return await serializePilotWrite(ctx.file, async () => {
      const checked = await ctx.verify(false);
      if (!checked.ok) return checked;
      if (!cleanBase(ctx.git, ctx.scope, ctx.base.head)) return stale;
      if (input.action === "capture" || input.action === "resume-idea") return saveOrSelectIdea(ctx, input, controller);
      return controller ? stale : confirmIdeaChange(ctx, input);
    });
  } catch { return stale; }
}
