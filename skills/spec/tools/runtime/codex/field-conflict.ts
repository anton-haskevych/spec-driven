import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { fullCommit } from "../../core/commit";
import { SPEC_NAME } from "../../launch/title";
import { fieldPlan, missingFocus, readFieldIntent, staleField } from "../../plan/ops/field";
import { readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { RECORD_LAYOUT } from "../../record/layout";
import type { OutboxEntry } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { reconcileAttempt } from "../../record/replay";
import { openRecordView, recordLayout } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { CLAUDE_CODE_SOURCE, readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "./board-invocation";
import { keepPublishedCommand, validFieldRequest } from "./field-request-target";
import type { RestartCatalogs } from "./installed-restart";
import { recordQueue, runPairedExport, type RecordScope } from "./paired-export";

const stale = { ok: false, reason: "Verify the original editor, refused field change and current published value. Keep the pending change intact." } as const;
type Field = "focus" | "owner";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function focusMove(input: unknown) {
  return validFieldRequest(input) && input.action === "field" && input.intent.key === "focus" && input.intent.focus === "move";
}

export function attemptedWriter(bound: BoardBinding, entry: OutboxEntry) {
  const { git, holder, cwd, input: { expectedOwn: ref } } = bound;
  if (!entry.attempt || entry.blocked || !entry.actor
    || !sameActor(entry.actor, { ref, host: holder.host })) return;
  const port = gitRecordPort(git);
  if (!port) return;
  const attempt = { kind: "at", sha: entry.attempt.previous?.[0] ?? entry.attempt.commit } as const;
  const proof = reconcileAttempt(port, attempt, entry, entry.attempt);
  const opened = openRecordView(port, attempt);
  if (!proof || !("unchanged" in proof) || !opened.ok) return;
  const stamp = readSessionDoc(opened.value.doc(sessionDocPath(ref))).doc;
  if (!stamp || !sameActor(stamp, entry.actor) || stamp.who !== holder.user
    || stamp.tree !== treeFolder(git, cwd) || "refs/heads/" + stamp.branch !== bound.pin.branch) return;
  return { stamp, port, first: attempt.sha };
}

export function pendingField(bound: BoardBinding, entry: OutboxEntry) {
  if (entry.command !== "field") return;
  const intent = readFieldIntent(entry.args);
  if (!intent || !isDeepStrictEqual(intent, entry.args)) return;
  const { expected, ...field } = intent;
  const request = { action: "field", intent: field };
  if (expected === undefined || !validFieldRequest(request) || (field.key !== "owner" && !focusMove(request))
    || attemptedWriter(bound, entry)?.stamp.spec !== intent.spec) return;
  return { kind: entry.refused ? "refused" : "queued", n: entry.n, spec: field.spec, expected,
    ...(field.key === "owner" ? { owner: field.value } : { focus: field.value }),
    ...(entry.refused && { reason: entry.refused }) };
}

function queueOf(bound: BoardBinding) {
  return recordQueue(bound.common, [bound.input.expectedOwn.source, CLAUDE_CODE_SOURCE]);
}

function refused(bound: BoardBinding, spec: string, key: Field) {
  const queue = queueOf(bound);
  if (!queue) return;
  const actor = { ref: bound.input.expectedOwn, host: bound.holder.host };
  const mine = queue.filter(({ entry }) => entry.refused && entry.command === "field" && entry.actor
    && sameActor(entry.actor, actor) && isRecord(entry.args) && entry.args.spec === spec && entry.args.key === key);
  const [item] = mine;
  if (mine.length !== 1 || !item?.entry.attempt) return;
  const { entry, file, text } = item;
  const intent = readFieldIntent(entry.args);
  if (!intent || !pendingField(bound, entry) || !readFileSync(file).equals(Buffer.from(text))) return;
  return { queue, entry, text, intent };
}

export function fieldHistory(bound: BoardBinding, entry: OutboxEntry, tip: string) {
  const original = attemptedWriter(bound, entry);
  if (!original) return;
  const { first, port } = original;
  const parent = bound.git.out(["--no-replace-objects", "show", "-s", "--format=%P", first]);
  if (!parent.ok || !fullCommit(parent.value) ||
    bound.git.run(["--no-replace-objects", "merge-base", "--is-ancestor", parent.value, tip]).code) return;
  const read = (sha: string) => {
    const view = openRecordView(port, { kind: "at", sha });
    if (view.ok && recordLayout(view.value) === RECORD_LAYOUT && original.stamp.spec)
      return readWritablePlan(view.value, original.stamp.spec)?.spec;
  };
  const before = read(parent.value), attempted = read(first);
  const intent = readFieldIntent(entry.args);
  if (before && attempted && intent && before.name === intent.spec && (before[intent.key] ?? null) === intent.expected
    && (attempted[intent.key] ?? null) === intent.value && before.joinedAt === attempted.joinedAt
    && before.joinedFrom === attempted.joinedFrom) return before;
}

async function preview(bound: BoardBinding, spec: string, key: Field) {
  if (!SPEC_NAME.test(spec) || !bound.active.matchesRequest(keepPublishedCommand(spec, key)) || !bound.current()) return;
  const selected = refused(bound, spec, key);
  const settings = loadSettings(bound.cwd);
  if (!selected || !settings.board.record || settings.docs !== "main") return;
  const { queue, entry, intent, text } = selected;
  const port = gitRecordPort(bound.git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at" || !entry.attempt || reconcileAttempt(port, tip, entry, entry.attempt)) return;
  const opened = openRecordView(port, tip);
  if (!opened.ok || recordLayout(opened.value) !== RECORD_LAYOUT) return;
  const plan = readWritablePlan(opened.value, spec);
  const change = fieldPlan(intent)(opened.value);
  if (!plan || plan.spec.layout !== RECORD_LAYOUT || !("refused" in change)) return;
  const published = plan.spec[key] ?? null;
  if (intent.value === published || intent.expected === published || intent.expected === intent.value) return;
  const history = fieldHistory(bound, entry, tip.sha);
  // A peer can remove focus after a stale move was refused. The original
  // conflict remains, but the current plan now reports "not in focus".
  const dropped = key === "focus" && published === null && intent.focus === "move"
    && entry.refused === staleField(spec, key)
    && change.refused === missingFocus(spec);
  if (!history || (!dropped && change.refused !== entry.refused) || history.joinedAt !== plan.spec.joinedAt
    || history.joinedFrom !== plan.spec.joinedFrom) return;
  const writer = await boardWriterSelection(bound);
  if (!writer) return;
  const { generation, selection } = writer;
  const { common, holder, input, pin } = bound;
  if (key === "owner" && input.executionPath !== join(selection.codexRoot, "skills/spec/SKILL.md")) return;
  const operation = { action: "drop", n: entry.n, tip: tip.sha, generation } as const;
  const scope: RecordScope = { ...selection, executionPath: input.executionPath, common, holder, operation,
    preview: { entries: queue.map(row => row.entry) } };
  const fingerprint = digest([pin, { ...scope, selectionId: pin.originalTurn }, text, published]);
  const answer = "Keep the published " + key;
  const display = (value: string | null | undefined) => value === null && key === "owner" ? "no owner" : JSON.stringify(value ?? "unset");
  const question = [
    "Keep the published " + key + " for " + spec + " at " + display(published) + "?",
    "Remove only your refused local change #" + entry.n + " from " + display(intent.expected) + " to " + display(intent.value) + ".",
    "Keep every other queued change. Nothing will be sent to the board.",
    "As " + JSON.stringify(holder.user) + " in " + JSON.stringify(bound.cwd) + ".",
    "Board " + tip.sha,
    "To discard that local change, say “Keep the published " + key + "”.",
  ].join("\n\n");
  const receipt = JSON.stringify({ spec, key, fingerprint: digest([fingerprint, question]) });
  return { receipt, question, answer, scope, operation, current: () => bound.current() && isDeepStrictEqual(queue, queueOf(bound)) };
}

export async function runFieldRecovery(argv: readonly string[], readers?: RestartCatalogs) {
  try {
    const pending = isDeepStrictEqual(argv, ["record", "pending"]);
    const confirm = isDeepStrictEqual(argv, ["reply", "keep-published"]);
    const key = argv[3] === "owner" ? "owner" : "focus";
    const spec = argv[2];
    if (!pending && !confirm && (!spec || !SPEC_NAME.test(spec)
      || !isDeepStrictEqual(argv, keepPublishedCommand(spec, key).split(" ")))) return stale;
    const bound = await bindBoardInvocation(confirm ? "reply" : "question", readers);
    if (!bound) return stale;
    const { active } = bound;
    if (pending) {
      if (!active.matchesRequest("record pending") || !await boardWriterSelection(bound)) return stale;
      const queue = queueOf(bound);
      const mine = queue?.map(({ entry }) => pendingField(bound, entry)).filter(Boolean);
      if (!queue || mine?.length !== 1 || !mine[0] || !(await active.refresh()).ok || !bound.current()
        || !isDeepStrictEqual(queue, queueOf(bound))) return stale;
      return { ok: true, value: { ...mine[0], pending: queue.length } } as const;
    }
    const target = confirm ? parseJson(bound.saved ?? "") : { spec, key };
    if (!isRecord(target) || typeof target.spec !== "string" || (target.key !== "owner" && target.key !== "focus")) return stale;
    const draft = await preview(bound, target.spec, target.key);
    if (!draft || !(await active.refresh()).ok || !draft.current()) return stale;
    if (!confirm) return createExclusive(bound.file, draft.receipt, crypto.randomUUID())
      ? { ok: true, value: { kind: "question", finalAnswer: draft.question } } as const : stale;
    const decision = [draft.answer, draft.answer + ".", "Yes, " + draft.answer.toLowerCase()];
    if (draft.receipt !== bound.saved || !active.matchesQuestion(draft.question) || !decision.some(text => active.matchesAnswer(text))) return stale;
    const result = await runPairedExport(bound.input, draft.operation, async scope => {
      if (!isDeepStrictEqual(scope, draft.scope) || scope.selectionId !== active.selectionId
        || !(await active.refresh()).ok || !draft.current() || !bound.consume()) return stale;
      return { ok: true, value: true };
    }, bound.deps);
    if (!result.ok || result.value.kind !== "dropped") return stale;
    const line = "Kept the published " + target.key + " for " + target.spec + ". Removed only local change #"
      + draft.operation.n + ". Nothing was sent.";
    return { ok: true, value: { ...result.value, line } } as const;
  } catch { return stale; }
}

if (import.meta.main) {
  const result = await runFieldRecovery(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
