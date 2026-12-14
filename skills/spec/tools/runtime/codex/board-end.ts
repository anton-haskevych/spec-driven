import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { phaseDocPath, specDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { treeWork } from "../../workspaces/changes";
import { sameSession } from "../identity";
import { quietWriterState } from "../writer-drained";
import type { BoardBinding } from "./board-invocation";
import type { JoinedPublication } from "./completed-join";
import type { RestartCatalogs } from "./installed-restart";
import { noOutstandingWrites } from "./board-outstanding";
export { noOutstandingWrites } from "./board-outstanding";
import { fieldAnswer } from "./field-request-target";
import { readEntry } from "./managed-entry-intent";
import type { PairedPlan } from "./paired-plan";
import { runPairedSession, type SessionScope } from "./paired-session";

const blocked = { ok: false, reason: "Keep the session open. Verify the completed board operation, stamp, claims and pending writes." } as const;
const ok = { ok: true, value: true } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function stamp(bound: BoardBinding, view: RecordView) {
  if (view.tip.kind !== "at") return;
  const { input: { expectedOwn: ref }, common, git, holder, pin } = bound;
  const path = sessionDocPath(ref);
  const doc = readSessionDoc(view.doc(path)).doc;
  const version = view.version(path);
  if (!doc?.spec || doc.mode !== "execute" || doc.title || !version || doc.who !== holder.user
    || !sameActor(doc, { ref, host: holder.host }) || "refs/heads/" + doc.branch !== pin.branch) return;
  const last = git.out(["--no-replace-objects", "log", "-1", "--format=%H", view.tip.sha, "--", path]);
  if (!last.ok || !fullCommit(last.value)) return;
  const sha = last.value;
  const identity = digest([bound.cwd, common, ref, holder, pin.originKey, pin.branch, pin.floor, pin.socket, sha, version]);
  const file = join(common, "spec-driven-board-end-" + identity + ".json");
  return { file, identity, version, sha, spec: doc.spec, planVersion: doc.planVersion };
}

type Stamp = NonNullable<ReturnType<typeof stamp>>;

type Evidence = string | { instruction: string; completedJoin: boolean };

function proof(current: Stamp, generation: string, question: Evidence, turn: string, field?: string) {
  return JSON.stringify({ generation, question, turn, field, key: digest([current.identity, generation, question, turn, ...(field ? [field] : [])]) });
}

function recorded(current: Stamp) {
  const text = readEntry(current.file);
  if (!text) return;
  const data = parseJson(text);
  if (!isRecord(data)) return;
  const { generation, question, turn, field } = data;
  if (field !== undefined && (typeof field !== "string" || !field)) return;
  const evidence = typeof question === "string" ? question : isRecord(question)
    && typeof question.instruction === "string" && typeof question.completedJoin === "boolean"
    && (!field || (!question.completedJoin && question.instruction === field))
    ? { instruction: question.instruction, completedJoin: question.completedJoin } : undefined;
  if (typeof generation === "string" && evidence && typeof turn === "string"
    && text === proof(current, generation, evidence, turn, field)) return { generation, question: evidence, turn, text, field };
}

async function activeTurn(bound: BoardBinding, current: Stamp, question: Evidence, field?: string) {
  const { active } = bound;
  const { spec } = current;
  if (field && !active.matchesRequest(field)) return;
  if (!bound.current()) return;
  if (typeof question !== "string") {
    if ((field && (question.instruction !== field || question.completedJoin)) || active.selectionId !== bound.pin.originalTurn || !active.matchesRequest(question.instruction)) return;
  } else {
    const answer = field ? fieldAnswer(field)
      : active.matchesRequest("join " + spec) ? "Yes, join this spec" : "Yes, update this plan";
    if (!active.matchesQuestion(question) || !active.matchesAnswer(answer)) return;
  }
  const fresh = await active.refresh();
  if (fresh.ok && bound.current()) {
    const receipt = [bound.pin, fresh.value.receipts, readEntry(bound.file)];
    if (typeof question !== "string" || question.startsWith(COMPLETED_JOIN_END + "\n\n")) receipt.push(current.identity);
    return digest(receipt);
  }
}

type FieldStamp = { action: "field"; spec: string; generation: string; expectedTip: string; request: string };
export async function rememberBoardSession(bound: BoardBinding, operation: PairedPlan | FieldStamp, sha: string, question: Evidence) {
  try {
    const port = gitRecordPort(bound.git);
    if (!port || !fullCommit(sha) || !bound.current()) return false;
    const { generation, expectedTip } = operation;
    const before = openRecordView(port, expectedTip ? { kind: "at", sha: expectedTip } : { kind: "absent" });
    const after = openRecordView(port, { kind: "at", sha });
    if (!before.ok || !after.ok) return false;
    const current = stamp(bound, after.value);
    const spec = operation.action === "plan" ? operation.intent.spec : operation.spec;
    if (!current || current.spec !== spec || current.sha !== sha) return false;
    // An ordinary execution and a standalone plan write both stamp mode "execute".
    if (before.value.version(sessionDocPath(bound.input.expectedOwn))) {
      if (operation.action === "field") return false;
      const prior = stamp(bound, before.value);
      if (!prior || prior.spec !== spec || recorded(prior)?.generation !== generation) return false;
    }
    const field = operation.action === "field" ? operation.request : undefined;
    const turn = await activeTurn(bound, current, question, field);
    return !!turn && noOutstandingWrites(bound).ok && bound.current()
      && createExclusive(current.file, proof(current, generation, question, turn, field), crypto.randomUUID());
  } catch { return false; }
}

export const COMPLETED_JOIN_END =
  "After publishing the edit, end only this Codex board registration if the board is unchanged and no work is pending.";

function endState(bound: BoardBinding, completedJoinOnly: boolean) {
  const { git } = bound;
  if (!bound.current() || !noOutstandingWrites(bound).ok) return blocked;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return blocked;
  const view = openRecordView(port, tip);
  const current = view.ok && stamp(bound, view.value);
  if (!current) return blocked;
  const saved = recorded(current);
  if (!saved) return blocked;
  const completedJoin = typeof saved.question !== "string" ? saved.question.completedJoin : saved.question.startsWith(COMPLETED_JOIN_END + "\n\n");
  if (completedJoinOnly && !completedJoin) return blocked;
  const { spec, sha } = current;
  const clean = (view: RecordView) => {
    if (typeof saved.question !== "string" && (view.tip.kind !== "at" || view.tip.sha !== sha)) return false;
    if (!completedJoin) return true;
    const work = treeWork(git);
    return view.tip.kind === "at" && view.tip.sha === sha && work.ok && work.value.ahead === 0 && work.value.edited === 0;
  };
  if (!view.ok || !clean(view.value)) return blocked;
  const published = openRecordView(port, { kind: "at", sha });
  const plan = published.ok && readWritablePlan(published.value, spec);
  if (!published.ok || !plan || plan.spec.planVersion !== current.planVersion) return blocked;
  const unchanged = () => bound.current() && readEntry(current.file) === saved.text;
  return { ok: true, current, saved, plan, published, clean, unchanged } as const;
}

type EndState = Extract<ReturnType<typeof endState>, { ok: true }>;

export async function finishBoardSession(bound: BoardBinding, completedJoin?: true | JoinedPublication) {
  const state = endState(bound, completedJoin === true);
  if (!state.ok) return state;
  const { current, saved } = state;
  const granted = async () => await activeTurn(bound, current, saved.question, saved.field) === saved.turn;
  if (!await granted()) return blocked;
  const result = await end(bound, state, granted);
  if (completedJoin && completedJoin !== true && result.ok && result.value.kind === "ended" && completedJoin.sha === current.sha) {
    const { rememberCodexJoin } = await import("./completed-join");
    rememberCodexJoin(bound, state.plan, { ...completedJoin, generation: saved.generation, tip: result.value.sha });
  }
  return result;
}

const endAnswer = "Yes, end this registration";

async function recovery(bound: BoardBinding, state: EndState) {
  const { active, input, common } = bound;
  const { saved, current, unchanged } = state;
  const { spec, sha, identity } = current;
  if (saved.field || !SPEC_NAME.test(spec) || !active.matchesRequest("end board " + spec) || !quietWriterState(common)) return;
  const { boardWriterSelection } = await import("./board-invocation");
  const writer = await boardWriterSelection(bound);
  if (!writer || writer.generation !== saved.generation) return;
  const evidence = async () => {
    if (typeof saved.question !== "string") return;
    const approval = await active.completedBoardApproval(spec, saved.question);
    if (!approval || !unchanged()) return;
    const { binding, originalTurn, receipts } = approval;
    const old = join(common, "spec-driven-board-proposal-" + digest([input.expectedOwn, originalTurn]) + ".json");
    const spent = readEntry(old);
    if (!spent || !/^\{"spent":"[a-f0-9]{64}"\}$/.test(spent)) return;
    const pin = { ...bound.pin, binding, originalTurn };
    if (digest([pin, receipts, spent, identity]) !== saved.turn || !(await active.refresh()).ok
      || !unchanged() || readEntry(old) !== spent) return;
    return { old, spent };
  };
  const prior = await evidence();
  if (!prior) return;
  const key = digest([bound.pin, saved.text, identity, prior]);
  const question = [
    "End this Codex registration for " + spec + " in " + JSON.stringify(bound.cwd) + "?",
    "The task edit is already published at " + sha + ".",
    "Remove only this session from the board. Keep the edit, local files and other registrations unchanged.",
    'Reply exactly "' + endAnswer + '" to confirm.',
  ].join("\n\n");
  const receipt = digest([key, question]);
  const currentProof = () => unchanged() && readEntry(prior.old) === prior.spent && quietWriterState(common);
  return { receipt, question, currentProof, granted: async () => isDeepStrictEqual(prior, await evidence()) };
}

export async function prepareInterruptedEnd(spec: string, readers?: RestartCatalogs): Promise<Result<string>> {
  try {
    const { bindBoardInvocation } = await import("./board-invocation");
    const bound = await bindBoardInvocation("question", readers);
    if (!bound) return blocked;
    const state = endState(bound, true);
    if (!state.ok || state.current.spec !== spec) return blocked;
    const draft = await recovery(bound, state);
    if (!draft || !draft.currentProof() || !createExclusive(bound.file, draft.receipt, crypto.randomUUID())) return blocked;
    return { ok: true, value: draft.question };
  } catch { return blocked; }
}

export async function confirmInterruptedEnd(readers?: RestartCatalogs) {
  try {
    const { bindBoardInvocation } = await import("./board-invocation");
    const bound = await bindBoardInvocation("reply", readers);
    if (!bound?.saved || !bound.active.matchesAnswer(endAnswer)) return blocked;
    const state = endState(bound, true);
    if (!state.ok) return blocked;
    const draft = await recovery(bound, state);
    if (!draft || draft.receipt !== bound.saved || !bound.active.matchesQuestion(draft.question)
      || !draft.currentProof() || !bound.consume()) return blocked;
    return await end(bound, { ...state, unchanged: draft.currentProof }, draft.granted);
  } catch { return blocked; }
}

async function end(bound: BoardBinding, state: EndState, granted: () => Promise<boolean>) {
  const { input, common, holder, active, deps } = bound;
  const { current, saved, plan, published, clean, unchanged } = state;
  const { spec, version } = current;
  const target = { spec, generation: saved.generation };
  const authorize = async (scope: SessionScope) => unchanged() && scope.common === common
    && sameSession(scope.own, input.expectedOwn) && isDeepStrictEqual(scope.holder, holder)
    && scope.selectionId === active.selectionId && await granted() ? ok : blocked;
  const seen = await runPairedSession(input, { action: "notice", ...target }, authorize, deps);
  if (!seen.ok) return seen;
  if (seen.value.kind !== "notice") return blocked;
  const { receipt } = seen.value;
  if (receipt.sessionVersion !== version || receipt.mode !== "execute" || receipt.planVersion !== current.planVersion
    || receipt.specVersion !== published.value.version(specDocPath(spec))
    || !isDeepStrictEqual(receipt.phaseVersions, plan.phases.map(phase => published.value.version(phaseDocPath(spec, phase.id))))) return blocked;
  return runPairedSession(input, { action: "end", ...target, receipt }, authorize, {
    ...deps, standaloneEnd(fresh) {
      return unchanged() && clean(fresh) && isDeepStrictEqual(stamp(bound, fresh), current) && noOutstandingWrites(bound).ok && unchanged()
        ? ok : blocked;
    },
  });
}
