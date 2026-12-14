import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import { runnerName } from "../../core/git";
import { parseJson } from "../../core/json";
import { allowedStatuses } from "../../core/taxonomy";
import { fieldPlan, readFieldIntent, type FieldIntent } from "../../plan/ops/field";
import { readWritablePlan } from "../../plan/state-source";
import { loadSettings } from "../../playbook/settings";
import { RECORD_LAYOUT } from "../../record/layout";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort, type RecordPort } from "../../record/ref";
import { reconcileAttempt } from "../../record/replay";
import { openRecordView, recordLayout, type RecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { CLAUDE_CODE_SOURCE, readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { noOutstandingWrites } from "./board-end";
import type { BoardBinding } from "./board-invocation";
import { clearQueue } from "./field-request-guard";
import { fieldAnswer, fieldText, validFieldRequest, type FieldRequest } from "./field-request-target";
import { readEntry } from "./managed-entry-intent";
import type { RecordScope } from "./paired-export";
import type { FieldScope } from "./paired-fields";

const unavailable = { ok: false, reason: "Cannot read the current board on origin. Reconnect before sending. Nothing new was queued." } as const;
export const stale = { ok: false, reason: "Verify the active field request, installed writers, pending change and current board." } as const;

type Base = Omit<FieldScope, "operation">;
export type FieldReader = Pick<BoardBinding, "common" | "holder" | "git" | "cwd"> & {
  input: Pick<BoardBinding["input"], "expectedOwn">;
  pin: { branch: string; originalTurn: string };
  select(): Promise<{ generation: string; base: Base } | undefined>;
};

function queued(bound: FieldReader, port: RecordPort, view: RecordView) {
  const { common, input: { expectedOwn: ref }, holder } = bound;
  const dir = outboxDir(common);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() || readdirSync(dir).length !== 1) return;
  const [entry] = listOutbox(dir, ref.source.runtime === "claude" ? [ref.source] : [ref.source, CLAUDE_CODE_SOURCE]);
  if (!entry || entry.command !== "field" || entry.refused !== undefined || entry.blocked || !entry.attempt
    || !entry.actor || !sameActor(entry.actor, { ref, host: holder.host })) return;
  const file = join(dir, entry.n + ".json");
  const text = readEntry(file);
  if (!text || lstatSync(file).nlink !== 1 || !isDeepStrictEqual(parseJson(text), entry)) return;
  const intent = readFieldIntent(entry.args);
  if (!intent || intent.expected === undefined || !isDeepStrictEqual(intent, entry.args)) return;
  const { expected, ...field } = intent;
  if (!validFieldRequest({ action: "field", intent: field })) return;
  const prior = reconcileAttempt(port, view.tip, entry, entry.attempt);
  if (prior && !("unchanged" in prior)) return;
  return { intent, expected, entry, text, landed: !!prior };
}

function registration(bound: FieldReader, view: RecordView, spec: string) {
  const { input: { expectedOwn: ref }, holder, pin } = bound;
  const path = sessionDocPath(ref);
  if (!view.version(path)) return "absent";
  const doc = readSessionDoc(view.doc(path)).doc;
  if (doc && sameActor(doc, { ref, host: holder.host }) && doc.who === holder.user && doc.spec === spec
    && doc.tree === treeFolder(bound.git, bound.cwd) && "refs/heads/" + doc.branch === pin.branch) return "present";
}

function beforeAttempt(bound: FieldReader, port: RecordPort, sha: string, spec: string) {
  const parent = bound.git.out(["--no-replace-objects", "show", "-s", "--format=%P", sha]);
  if (!parent.ok || !fullCommit(parent.value)) return;
  const prior = openRecordView(port, { kind: "at", sha: parent.value });
  if (prior.ok && registration(bound, prior.value, spec) === "absent") return parent.value;
}

function describe(intent: FieldIntent, prior: string | null, change: ReturnType<ReturnType<typeof fieldPlan>>, landed: boolean) {
  const { spec, key, value } = intent;
  const display = (text: string | null) => text === null ? "unset" : JSON.stringify(text);
  const planned = spec + " " + key + " from " + display(prior) + " to " + display(value);
  if (landed) return "The queued change already landed. Clear the pending change for " + planned + " without resending.";
  if ("refused" in change) return "Flag the conflict for " + planned + " and keep it locally. " + change.refused;
  if ("unchanged" in change) return "The board already has the requested value. Clear the pending change for " + planned + ".";
  return "Change " + planned + " on the shared board?";
}

export async function fieldPreview(bound: BoardBinding, request: FieldRequest) {
  const { input, active, holder, common } = bound;
  if (!active.matchesRequest(fieldText(request)) || !bound.current()) return stale;
  return scopedFieldPreview({ ...bound, async select() {
    const { boardWriterSelection } = await import("./board-invocation");
    const writer = await boardWriterSelection(bound);
    if (writer) return { generation: writer.generation, base: { ...writer.selection, executionPath: input.executionPath, common, holder } };
  } }, request);
}

async function readFieldPreview(bound: FieldReader, request: FieldRequest) {
  const { git, cwd, holder, common } = bound;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || !tip || "reason" in tip) return unavailable;
  if (tip.kind !== "at") return stale;
  const settings = loadSettings(cwd);
  const opened = openRecordView(port, tip);
  if (!settings.board.record || settings.docs !== "main" || !opened.ok || recordLayout(opened.value) !== RECORD_LAYOUT) return stale;
  const view = opened.value;
  const pending = request.action === "sync" ? queued(bound, port, view) : undefined;
  const intent = request.action === "field" ? structuredClone(request.intent) : pending?.intent;
  if (!intent || (!pending && !clearQueue(common))) return stale;
  if (!pending && intent.key === "owner" && intent.value?.toLowerCase() === "me") {
    const me = runnerName(git);
    if (!me.ok || me.value !== holder.user) return stale;
    intent.value = me.value;
    if (!validFieldRequest({ action: "field", intent })) return stale;
  }
  const { key, spec } = intent;
  if (key === "status") {
    const statuses = allowedStatuses(cwd);
    if (statuses.length && !statuses.includes(intent.value ?? "")) return stale;
  }
  const plan = readWritablePlan(view, spec);
  const stamp = registration(bound, view, spec);
  if (!stamp || !plan || plan.spec.layout !== RECORD_LAYOUT) return stale;
  const current = plan.spec[key] ?? null;
  const prior = pending ? pending.expected : current;
  const change = fieldPlan({ ...intent, expected: prior })(view);
  if (!pending && (!("ops" in change) || (stamp === "absent" && !noOutstandingWrites(bound).ok))) return stale;
  const writer = await bound.select();
  if (!writer) return stale;
  const { generation, base } = writer;
  const scope: FieldScope | RecordScope = pending
    ? { ...base, operation: { action: "sync", generation, tip: tip.sha }, preview: { entries: [pending.entry] } }
    : { ...base, operation: { action: "field", intent, prior, generation } };
  const end = pending ? pending.landed && pending.entry.attempt?.commit === tip.sha && stamp === "present"
    ? beforeAttempt(bound, port, tip.sha, spec) : undefined : stamp === "absent" ? tip.sha : undefined;
  const conflict = pending && !pending.landed && "refused" in change && base.runtime === "codex" ? {
    entry: pending.entry, refusal: change.refused, field: key, spec, previous: prior, queued: intent.value, published: current,
    canKeepPublished: (key === "owner" || (key === "focus" && intent.focus === "move")) && current !== prior && current !== intent.value,
  } : undefined;
  return { ok: true, tip, pending, end, scope, conflict, spec, key, current, prior, intent, change,
    planVersion: plan.spec.planVersion } as const;
}

export async function scopedFieldPreview(bound: FieldReader, request: FieldRequest) {
  const reviewed = await readFieldPreview(bound, request);
  if (!reviewed.ok) return reviewed;
  const { tip, pending, end, scope, conflict, spec, prior, intent, change, planVersion } = reviewed;
  const { pin, cwd, holder } = bound;
  const command = fieldText(request);
  const fingerprint = Bun.CryptoHasher.hash("sha256", JSON.stringify([pin, request, tip.sha, pending?.text, end,
    { ...scope, selectionId: pin.originalTurn }, ...(conflict ? [conflict] : [])]), "hex");
  const receipt = JSON.stringify({ request, fingerprint });
  const question = () => [
    describe(intent, prior, change, pending?.landed ?? false),
    "As " + JSON.stringify(holder.user) + " using " + (scope.runtime === "codex" ? "Codex" : "Claude")
      + " in " + JSON.stringify(cwd) + " on " + JSON.stringify(pin.branch) + ".",
    ...(pending ? ["Reconcile only queued change #" + pending.entry.n + " by its original actor on " + JSON.stringify(holder.host) + "."]
      : ["If the send fails, keep the change locally for explicit sync."]),
    end ? "End only this standalone board registration after verification." : "Preserve existing session registrations.",
    "Board " + tip.sha,
    'Reply exactly "' + fieldAnswer(command) + '" to confirm.',
  ].join("\n\n");
  const { expected, ...field }: FieldIntent = intent;
  const decision = pending
    ? { action: conflict ? "keep-pending" as const : "replay" as const, intent: field, prior, n: pending.entry.n }
    : { action: "field" as const, intent: field, prior };
  return { ok: true, scope, receipt, question, command, end, spec, tip: tip.sha, conflict,
    decision, planVersion, queuedText: pending?.text } as const;
}
