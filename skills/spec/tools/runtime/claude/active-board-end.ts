import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { SPEC_NAME } from "../../launch/title";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { treeWork } from "../../workspaces/changes";
import { noOutstandingWrites } from "../codex/board-end";
import { rememberCompletedJoin } from "../codex/completed-join";
import { readEntry } from "../codex/managed-entry-intent";
import { joinedStamp } from "./active-board-stamp";
import type { ClaudeEntryReceipt } from "./active-capture";
import { endRegistration, type Binding } from "./active-field-end";
import { approval, type ActiveDecision } from "./active-plan";
import { activePlanWriter } from "./active-plan-writer";
import type { ClaudePairedDeps } from "./paired-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

type Writer = Binding["writer"];
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
export type EndRequest = { action: "end"; spec: string };
export type EndStage = "writer" | "transcript" | "request" | "checkout" | "pending" | "board" | "stamp"
  | "question" | "receipt" | "writer-refresh" | "approval" | "transcript-refresh" | "registration-refresh"
  | "consume" | "registration" | "notice" | "end" | "interrupted";
type Report = (stage: EndStage) => void;
type Scope = {
  request: EndRequest; requestTurn: string; question: string; caller: ClaudeEntryReceipt; selectionId: string;
  head: string; branch: string; originKey: string; generation: string; tip: string; sessionVersion: string; planVersion: number;
};
export interface ClaudeEndAuthority {
  onRefusal?: Report;
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<ActiveDecision<Scope>>>;
}

const stale = { ok: false, reason: "Verify this Claude board registration, finish pending work and request a fresh end preview." } as const;
const answer = "Yes, end this registration";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function validEndRequest(input: unknown): input is EndRequest {
  return isRecord(input) && Object.keys(input).length === 2 && input.action === "end"
    && typeof input.spec === "string" && SPEC_NAME.test(input.spec);
}

function clean(writer: Writer) {
  const work = treeWork(writer.git);
  return work.ok && work.value.ahead === 0 && work.value.edited === 0;
}

function proposal(writer: Writer, turns: Turns, prompt: Turns["current"], request: EndRequest) {
  const { git, pin, generation, caller } = writer;
  const { selectionId, ...actor } = caller;
  const { spec } = request;
  if (!validEndRequest(request) || prompt.text !== "end " + spec) return "request" as const;
  if (!clean(writer)) return "checkout" as const;
  if (!noOutstandingWrites({ git, common: caller.common, input: { expectedOwn: caller.ref } }).ok) return "pending" as const;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return "board" as const;
  const opened = openRecordView(port, tip);
  if (!opened.ok) return "board" as const;
  const stamp = joinedStamp(writer, { spec, transcript: turns.file }, opened.value);
  if (!stamp) return "stamp" as const;
  const { version, planVersion } = stamp;
  const { id, promptId, promptIndex, turnIndex } = prompt;
  const fingerprint = digest([actor, pin, generation, turns.file, id, promptId, promptIndex, turnIndex, spec, tip.sha, stamp]);
  const file = join(caller.common, "spec-driven-claude-end-" + digest([caller.ref, id]) + ".json");
  const question = [
    "End this Claude board registration for " + spec + " in " + JSON.stringify(caller.cwd) + "?",
    "Remove only this session from the board. Keep all files, tasks and other registrations unchanged.",
    "Board " + tip.sha + " · Plan v" + planVersion + " · Proposal " + fingerprint.slice(0, 16),
    'Reply exactly "' + answer + '" to confirm.',
  ].join("\n\n");
  const { head, branch, originKey } = pin;
  const scope: Scope = { request, requestTurn: id, question, caller, selectionId, head, branch, originKey, generation,
    tip: tip.sha, sessionVersion: version, planVersion };
  return { scope, stamp, file, target: { spec, published: tip.sha, version, planVersion },
    receipt: digest([fingerprint, question]), view: opened.value };
}

function transcript(writer: Writer, read: typeof readPickupTurns) {
  const { cwd, ref } = writer.caller;
  return read(writer.home, cwd, ref.id, AbortSignal.timeout(5000));
}

export async function prepareActiveClaudeEnd(input: EndRequest, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns, onRefusal?: Report): Promise<Result<string>> {
  const refuse = (stage: EndStage) => { onRefusal?.(stage); return stale; };
  try {
    const request = structuredClone(input);
    const writer = await activePlanWriter(deps);
    if (!writer) return refuse("writer");
    const turns = await transcript(writer, read);
    if (!turns) return refuse("transcript");
    const draft = proposal(writer, turns, turns.current, request);
    if (typeof draft === "string") return refuse(draft);
    if (!await writer.current()) return refuse("writer-refresh");
    if (!isDeepStrictEqual(turns, await transcript(writer, read))) return refuse("transcript-refresh");
    if (!createExclusive(draft.file, draft.receipt, crypto.randomUUID())) return refuse("receipt");
    return { ok: true, value: draft.scope.question };
  } catch { return refuse("interrupted"); }
}

interface Confirmation {
  authority: ClaudeEndAuthority;
  select: Binding["select"];
  deps?: ClaudePairedDeps;
  read: typeof readPickupTurns;
}

export async function confirmRegistrationEnd(input: EndRequest, { authority, select, deps, read }: Confirmation) {
  const refuse = (stage: EndStage) => { authority.onRefusal?.(stage); return stale; };
  try {
    const request = structuredClone(input);
    const writer = await activePlanWriter(deps);
    if (!writer) return refuse("writer");
    const turns = await transcript(writer, read);
    if (!turns?.previous?.final || turns.current.text !== answer) return refuse("transcript");
    const draft = proposal(writer, turns, turns.previous, request);
    if (typeof draft === "string") return refuse(draft);
    if (turns.previous.final !== draft.scope.question) return refuse("question");
    if (readEntry(draft.file) !== draft.receipt) return refuse("receipt");
    const { file, stamp, receipt, scope } = draft;
    const expected = { scope, turn: turns.current.id, approved: true, unanswered: false };
    const changedAt = () => lstatSync(turns.file[0]!, { bigint: true }).ctimeNs;
    const original = changedAt();
    const consumed = digest([receipt, turns.current.id, scope.selectionId]);
    const current = () => changedAt() === original && readEntry(stamp.file) === stamp.digest && clean(writer);
    const spent = () => readEntry(file) === consumed && current();
    const verify = async () => {
      if (!await approval(authority, expected)) return "approval" as const;
      if (!isDeepStrictEqual(turns, await transcript(writer, read))) return "transcript-refresh" as const;
      return true as const;
    };
    if (!await writer.current()) return refuse("writer-refresh");
    const verified = await verify();
    if (verified !== true) return refuse(verified);
    if (!current()) return refuse("registration-refresh");
    if (!changeIfUnchanged(file, receipt, consumed)) return refuse("consume");
    const granted = async () => spent() && await verify() === true && spent();
    let stage: EndStage = "registration";
    const tracked: Binding["select"] = (bound, operation, run) => {
      stage = operation.action === "notice" ? "notice" : "end";
      return select(bound, operation, run);
    };
    const sha = await endRegistration({ writer, select: tracked, spent, granted }, draft.target, draft.view);
    if (!sha) return refuse(stage);
    rememberCompletedJoin(writer, draft.view, request.spec, sha);
    return { ok: true, value: { kind: "ended", sha } } as const;
  } catch { return refuse("interrupted"); }
}
