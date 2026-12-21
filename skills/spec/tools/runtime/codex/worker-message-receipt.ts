import type { prepareResume, ResumeContext } from "../../crew/resume-admission";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { systemRunner, type Runner } from "../../core/run";
import { settleResumeToken } from "../../crew/capacity-lock";
import { machineDirectory } from "../../crew/machine-index";
import { digest } from "../../crew/wait-state";
import { messageFile, observedMessage } from "../../crew/worker-followup";
import { bootstrapPin, type WorkerHandle } from "../../crew/worker-ownership";
import { exitedPreparation, identifyLauncher, retireLauncher, type Launcher } from "../../workspaces/interrupted-launch";
import { assignmentTurns } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { assignedThread } from "./worker-handoff";
import { inputDigest, inputHistory } from "./worker-inputs";

type Turns = Awaited<ReturnType<typeof assignmentTurns>>;
export type Authority = { controller: string; runner: Runner; store?: ResumeContext["store"]; execution?: ResumeContext };
type Attempt = {
  prepared?: true;
  fifo?: true;
  owner: string;
  controller: string;
  resume: boolean;
  turns: string;
  boundary: string;
  input: string;
  sender: Launcher;
  submitted?: true;
  accepted?: string;
};
const uncertain = "Delivery unconfirmed. Preserve the worker and check again on the next crew observation. Do not resend.";
const owner = (handle: WorkerHandle) => bootstrapPin(handle.reservation, handle.session, handle.turn);
const capacityToken = (attempt: Attempt) => "resume-" + digest([attempt.owner, attempt.sender.nonce]);

function encode(attempt: Attempt) {
  return JSON.stringify({ attempt, checksum: digest(attempt) });
}

function decode(text: string, handle: WorkerHandle): Attempt {
  const record = parseJson(text);
  if (!isRecord(record) || !isRecord(record.attempt) || record.checksum !== digest(record.attempt)
    || record.attempt.owner !== owner(handle) || typeof record.attempt.resume !== "boolean"
    || !isRecord(record.attempt.sender) || record.attempt.sender.launchKey !== handle.reservation.launchKey
    || ![record.attempt.input, record.attempt.controller, record.attempt.boundary, record.attempt.turns]
      .every(value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))) throw Error(uncertain);
  return record.attempt as Attempt;
}

export function reserveMessage(authority: Authority, handle: WorkerHandle, turns: Turns, input: unknown,
  boundary: string, resume: boolean, previous: string | undefined, check: () => void, admit?: Awaited<ReturnType<typeof prepareResume>>) {
  const { repository, launchKey } = handle.reservation;
  const sender = identifyLauncher(repository, launchKey, authority.runner);
  const fingerprint = inputDigest(input);
  if (!sender || !fingerprint) throw Error("Cannot verify message sender and input");
  const attempt: Attempt = { ...(admit && { fifo: true }), sender, controller: authority.controller, owner: owner(handle), input: fingerprint,
    turns: digest(turns.map(t => t.id)), boundary, resume };
  const path = messageFile(handle);
  mkdirSync(dirname(path), { recursive: true });
  if (realpathSync.native(dirname(path)) !== dirname(path)) throw Error("Unsafe evidence directory");
  const original = encode(admit ? { ...attempt, prepared: true } : attempt);
  const save = () => {
    check();
    if (!changeIfUnchanged(path, previous, original)) throw Error(uncertain);
  };
  let current = original;
  if (admit) {
    admit(digest(attempt), save);
    current = encode(attempt);
    if (!changeIfUnchanged(path, original, current)) throw Error(uncertain);
  } else save();
  return (evidence: Pick<Attempt, "submitted" | "accepted">) => {
    Object.assign(attempt, evidence);
    const next = encode(attempt);
    if (changeIfUnchanged(path, current, next)) current = next;
  };
}

async function matched(rpc: ProbeRpc, handle: WorkerHandle, turns: Turns, attempt: Attempt) {
  const latest = turns[0]!.id;
  const previous = attempt.resume ? turns.slice(1) : turns;
  if (digest(previous.map(turn => turn.id)) !== attempt.turns || (attempt.accepted && attempt.accepted !== latest)) return false;
  const history = await inputHistory(rpc, handle.session.id, latest);
  if (attempt.resume && history.length !== 1) return false;
  return digest(history.slice(0, -1)) === attempt.boundary && history.at(-1)?.fingerprint === attempt.input;
}

export async function reconcileMessage(rpc: ProbeRpc, handle: WorkerHandle, turns: Turns, current: () => boolean,
  directory = machineDirectory(), runner = systemRunner) {
  if (observedMessage(handle) !== null) return;
  const path = messageFile(handle);
  const text = readIfPresent(path);
  if (!text) throw Error(uncertain);
  const attempt = decode(text, handle);
  const valid = () => current() && readIfPresent(path) === text;
  if (!valid()) throw Error(uncertain);
  const { repository } = handle.reservation;
  const marker = join(repository, "spec-board", "workspace.legacy-" + attempt.sender.pid + "-" + attempt.sender.nonce);
  if (attempt.sender.pid !== process.pid && lstatSync(marker, { throwIfNoEntry: false })
    && !retireLauncher(repository, attempt.sender, runner, valid, [])) throw Error(uncertain + " Sender still active or disputed.");
  if (attempt.prepared === true) {
    if (attempt.fifo !== true || !attempt.resume || attempt.submitted || attempt.accepted
      || handle.reservation.target.kind !== "execute" || !exitedPreparation(repository, attempt.sender, runner)
      || digest(turns.map(t => t.id)) !== attempt.turns || !valid()) throw Error(uncertain);
    const { prepared, ...identity } = attempt;
    if (!changeIfUnchanged(path, text, "observed " + digest(identity))) throw Error(uncertain);
    return;
  }
  const status = await assignedThread(rpc, handle);
  if (!["idle", "active", "notLoaded"].includes(String(status)) || turns[0]?.unfinished
    || !await matched(rpc, handle, turns, attempt) || digest(await assignmentTurns(rpc, handle)) !== digest(turns)
    || !valid()) throw Error(uncertain);
  if (attempt.resume && !attempt.fifo && handle.reservation.target.kind === "execute") {
    if (!settleResumeToken(directory, capacityToken(attempt))) throw Error("Resume capacity ownership unverified");
  }
  const { accepted, submitted, ...identity } = attempt;
  if (!valid() || !changeIfUnchanged(path, text, "observed " + digest(identity))) throw Error(uncertain);
}
