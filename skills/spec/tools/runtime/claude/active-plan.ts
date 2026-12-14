import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { needsPlanDecision, planInstruction } from "../../plan/instruction";
import { readWritablePlan } from "../../plan/state-source";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { boardQuestion } from "../codex/board-invocation-question";
import { resolveEdit, validRequest, type BoardRequest } from "../codex/board-invocation-target";
import { readEntry } from "../codex/managed-entry-intent";
import { systemBoardWriter } from "../codex/paired-board-writer";
import { previewPairedPlan, runPairedPlan, type PairedPlan, type PlanScope } from "../codex/paired-plan";
import type { ClaudeEntryReceipt } from "./active-capture";
import { rememberJoinedStamp } from "./active-board-stamp";
import { activePlanWriter, type ReportWriterRefusal } from "./active-plan-writer";
import { exactBanner, joinRunner, joinTarget, type Banner, type JoinStep } from "./active-plan-join";
import { publishedPlanRefresh, type PublishedPlanRefresh } from "./active-plan-refresh";
import type { ClaudePairedDeps } from "./paired-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

type Step = JoinStep | { operation: Extract<PairedPlan, { action: "plan" }>; banner?: never; refresh?: PublishedPlanRefresh };
type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
type Scope = PlanScope & {
  caller: ClaudeEntryReceipt; request: BoardRequest; requestTurn: string; proposedAt: string; banner?: Banner;
  published?: PublishedPlanRefresh["pin"];
  originKey: string; branch: string; head: string; question: string;
};
export type ActiveDecision<S> = { scope: S; turn: string; approved: boolean; unanswered: boolean };
type Decision = ActiveDecision<Scope>;

export type ActivePlanSelection = { kind: "active-claude-plan" };
type Binding = { writer: ReturnType<Writer["bind"]>; operation: PairedPlan };
const writers = new WeakMap<ActivePlanSelection, Binding>();

export function selectedActivePlan(input: ActivePlanSelection, operation: PairedPlan) {
  const selected = writers.get(input);
  writers.delete(input);
  return selected && isDeepStrictEqual(selected.operation, operation) ? selected.writer : undefined;
}

async function select<T>(writer: Writer, step: Step, guard: Parameters<Writer["bind"]>[0], run: (input: ActivePlanSelection) => Promise<T>) {
  const token = { kind: "active-claude-plan" } as const;
  const selected = writer.bind(guard);
  if (step.banner) selected.bound.runner = joinRunner(writer, step, selected.bound);
  else if (step.refresh) selected.bound.readJoinedProgress = step.refresh.read;
  writers.set(token, { writer: selected, operation: structuredClone(step.operation) });
  try { return await run(token); } finally { writers.delete(token); }
}

export interface ClaudePlanAuthority {
  request?: BoardRequest;
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<Decision>>;
}

const stale = { ok: false, reason: "Refresh the Claude plan preview and confirm the exact board edit separately." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const transcript = ({ home, caller }: Writer, read: typeof readPickupTurns) =>
  read(home, caller.cwd, caller.ref.id, AbortSignal.timeout(5_000));
const pathFor = (writer: Writer, turn: string) =>
  join(writer.caller.common, "spec-driven-claude-plan-" + digest([writer.caller.ref, turn]) + ".json");

async function resolve(writer: Writer, request: BoardRequest, prompt: Turns["current"], proposedAt: string): Promise<Step | undefined> {
  if (prompt.text !== planInstruction(request) && (request.action === "join" || prompt.text !== "update " + request.spec)) return;
  const port = gitRecordPort(writer.git);
  const tip = port?.fetchTip();
  if (!port || !tip || "reason" in tip) return;
  const view = openRecordView(port, tip);
  if (!view.ok) return;
  if (request.action === "join") return joinTarget(writer, request.spec, view.value, proposedAt);
  if (tip.kind !== "at") return;
  const plan = readWritablePlan(view.value, request.spec);
  if (!plan) return;
  const operation = resolveEdit(request, plan, writer.generation, tip.sha);
  if (operation?.action !== "plan") return;
  const refresh = publishedPlanRefresh(writer, plan, tip.sha);
  if (refresh !== false) return { operation, refresh };
}

function proposal(writer: Writer, scope: PlanScope, input: { request: BoardRequest; proposedAt: string; prompt: Turns["current"]; file: string[] }, step: Step) {
  const { selectionId, ...caller } = writer.caller;
  const { request, proposedAt, prompt, file } = input;
  const unchanged = scope.transition.changes.length === 0;
  if (scope.selectionId !== selectionId || !isDeepStrictEqual(step.operation, scope.operation)
    || unchanged !== (step.banner?.existing ?? false)) return;
  const { id, promptId, turnIndex, promptIndex } = prompt;
  const fingerprint = digest([caller, writer.pin, file, id, promptId, turnIndex, promptIndex,
    request, proposedAt, { ...scope, selectionId: id }, ...(step.banner ? [step.banner] : step.refresh ? [step.refresh.pin] : [])]);
  const receipt = JSON.stringify({ request, proposedAt, fingerprint });
  const proposed = boardQuestion(scope, request);
  if (!step.banner) {
    if (!step.refresh) return { receipt, ...proposed };
    const { path, defaultBranch, commit } = step.refresh.pin;
    const source = "Use the published banner in " + JSON.stringify(path) + " on origin/" + defaultBranch + " at " + commit
      + ". Local files stay unchanged.";
    return { receipt, ...proposed, question: source + "\n\n" + proposed.question };
  }
  const { operation: { defaultBranch, main, expectedTip }, banner: { line, path, existing } } = step;
  const details = [
    "The checkout stays on " + JSON.stringify(writer.pin.branch) + " at " + writer.pin.head + ".",
    "Add this line to " + JSON.stringify(path) + " on origin/" + defaultBranch + " from " + main + ".",
    line,
  ];
  if (!existing) return { receipt, answer: proposed.answer, question: [...details, proposed.question].join("\n\n") };
  const answer = "Yes, publish the banner";
  const question = [
    "Finish joining " + request.spec + " as " + scope.holder.user + " in " + scope.cwd + "?",
    "Leave the existing board at " + expectedTip + " unchanged.", ...details,
    'Reply exactly "' + answer + '" to publish only this banner.',
  ].join("\n\n");
  return { receipt, answer, question };
}

export async function prepareActiveClaudePlan(input: BoardRequest, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns, report?: ReportWriterRefusal): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (!validRequest(request)) return stale;
    const writer = await activePlanWriter(deps, report);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const proposedAt = new Date().toISOString();
    const step = await resolve(writer, request, turns.current, proposedAt);
    if (!step) return stale;
    const preview = await select(writer, step, { spent: () => false, granted: async () => false },
      token => previewPairedPlan(token, step.operation, { ...systemBoardWriter, proposedAt }));
    if (!preview.ok) return preview;
    const draft = proposal(writer, preview.value, { request, proposedAt, prompt: turns.current, file: turns.file }, step);
    if (!draft || !await writer.current() || !isDeepStrictEqual(turns, await transcript(writer, read))
      || !createExclusive(pathFor(writer, turns.current.id), draft.receipt, crypto.randomUUID())) return stale;
    return { ok: true, value: draft.question };
  } catch { return stale; }
}

export async function approval<S>(authority: {
  authorize(scope: S, signal: AbortSignal): Promise<Result<ActiveDecision<S>>>;
}, decision: ActiveDecision<S>) {
  const signal = AbortSignal.timeout(5_000);
  const expired = Promise.withResolvers<typeof stale>();
  signal.addEventListener("abort", () => expired.resolve(stale), { once: true });
  const copy = structuredClone(decision.scope);
  const result = await Promise.race([authority.authorize(copy, signal), expired.promise]);
  return !signal.aborted && result.ok && isDeepStrictEqual(copy, decision.scope) && isDeepStrictEqual(result.value, decision);
}

function selectedPlan(writer: Writer, turns: Turns, input?: BoardRequest) {
  if (input) {
    const request = structuredClone(input);
    if (!validRequest(request) || needsPlanDecision(request) || planInstruction(request) !== turns.current.text) return;
    const file = pathFor(writer, turns.current.id);
    if (readEntry(file) !== undefined) return;
    return { prior: turns.current, file, saved: undefined, request, proposedAt: new Date().toISOString() };
  }
  const prior = turns.previous;
  if (!prior?.final) return;
  const file = pathFor(writer, prior.id);
  const saved = readEntry(file);
  const row = parseJson(saved ?? "");
  if (!saved || !isRecord(row) || !validRequest(row.request) || typeof row.proposedAt !== "string") return;
  return { prior, file, saved, request: row.request, proposedAt: row.proposedAt };
}

export async function confirmActiveClaudePlan(authority: ClaudePlanAuthority, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns, report?: ReportWriterRefusal): ReturnType<typeof runPairedPlan> {
  try {
    if (typeof authority?.authorize !== "function") return stale;
    const writer = await activePlanWriter(deps, report);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const selected = selectedPlan(writer, turns, authority.request);
    if (!selected) return stale;
    const { prior, file, saved, request, proposedAt } = selected;
    const step = await resolve(writer, request, prior, proposedAt);
    if (!step) return stale;
    const { caller, pin: { head, branch, originKey } } = writer;
    let decision: Decision | undefined;
    let consumed: string | undefined;
    const stamp = () => lstatSync(turns.file[0]!, { bigint: true }).ctimeNs;
    const original = stamp();
    const spent = () => !!decision && !!consumed && stamp() === original && readEntry(file) === consumed;
    const granted = async () => !!decision && await approval(authority, decision)
      && isDeepStrictEqual(turns, await transcript(writer, read)) && spent();
    const result = await select(writer, step, { spent, granted }, token => runPairedPlan(token, step.operation, async scope => {
      const draft = proposal(writer, scope, { request, proposedAt, prompt: prior, file: turns.file }, step);
      if (!draft || (saved && (saved !== draft.receipt || prior.final !== draft.question || turns.current.text !== draft.answer))) return stale;
      consumed = JSON.stringify({ spent: digest([draft.receipt, turns.current.id, caller.selectionId]) });
      const exact = { ...scope, caller, request, proposedAt, head, branch, originKey, question: saved ? draft.question : prior.text, requestTurn: prior.id,
        ...(step.banner ? { banner: step.banner } : step.refresh && { published: step.refresh.pin }) };
      const expected = { scope: exact, turn: turns.current.id, approved: true, unanswered: false };
      if (!await approval(authority, expected) || !await writer.current() || !isDeepStrictEqual(turns, await transcript(writer, read))
        || stamp() !== original || !changeIfUnchanged(file, saved, consumed)) return stale;
      decision = expected;
      return { ok: true, value: true };
    }, { ...systemBoardWriter, proposedAt }));
    if (step.banner && result.ok && (result.value.kind === "joined" || result.value.kind === "already")
      && !exactBanner(writer.git, step, result.value.main)) return {
      ok: false, recordSha: result.value.sha, attemptedBy: result.attemptedBy,
      reason: "The board is present. Verify the published banner before continuing.",
    };
    if (result.ok && (result.value.kind === "joined" || result.value.kind === "landed") && result.value.sha) {
      rememberJoinedStamp(writer, { spec: request.spec, transcript: turns.file, prior: step.operation.expectedTip,
        sha: result.value.sha, joined: result.value.kind === "joined", spent });
    }
    return result;
  } catch { return stale; }
}
