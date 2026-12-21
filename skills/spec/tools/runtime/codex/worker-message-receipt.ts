import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { systemRunner, type Runner } from "../../core/run";
import { machineDirectory } from "../../crew/machine-index";
import { digest } from "../../crew/wait-state";
import { messageFile, observedMessage } from "../../crew/worker-followup";
import { bootstrapPin, type WorkerHandle } from "../../crew/worker-ownership";
import { identifyLauncher, retireLauncher, type Launcher } from "../../workspaces/interrupted-launch";
import { assignmentTurns } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { assignedThread } from "./worker-handoff";
import { inputDigest, inputHistory } from "./worker-inputs";

type Turns = Awaited<ReturnType<typeof assignmentTurns>>;
export type Authority = { controller: string; runner: Runner; directory?: string; room?(): Promise<void> };
type Attempt = {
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
const capacityFile = (directory: string) => join(directory, "crew-capacity.lock");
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

export async function reserveMessage(authority: Authority, handle: WorkerHandle, turns: Turns, input: unknown,
  boundary: string, resume: boolean, previous: string | undefined, check: () => void, recheck: () => Promise<void>) {
  const { repository, launchKey } = handle.reservation;
  const sender = identifyLauncher(repository, launchKey, authority.runner);
  const fingerprint = inputDigest(input);
  if (!sender || !fingerprint) throw Error("Cannot verify message sender and input");
  const attempt: Attempt = { sender, controller: authority.controller, owner: owner(handle), input: fingerprint,
    turns: digest(turns.map(t => t.id)), boundary, resume };
  const path = messageFile(handle);
  mkdirSync(dirname(path), { recursive: true });
  if (realpathSync.native(dirname(path)) !== dirname(path)) throw Error("Unsafe evidence directory");
  const original = encode(attempt);
  if (!changeIfUnchanged(path, previous, original)) throw Error(uncertain);
  const lock = authority.directory && capacityFile(authority.directory);
  let charged = false;
  try {
    if (lock && authority.room) {
      // Older allocators cannot see private follow-ups. Keep their existing capacity fence until readback.
      charged = createExclusive(lock, capacityToken(attempt), crypto.randomUUID());
      if (!charged) throw Error("Capacity decision in progress");
      await recheck();
    }
    check();
    if (readIfPresent(path) !== original || (lock && readIfPresent(lock) !== capacityToken(attempt))) throw Error(uncertain);
  } catch (error) {
    if (lock && charged) removeIfUnchanged(lock, capacityToken(attempt));
    changeIfUnchanged(path, original, previous);
    throw error;
  }
  let current = original;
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
  const status = await assignedThread(rpc, handle);
  if (!["idle", "active", "notLoaded"].includes(String(status)) || turns[0]?.unfinished
    || !await matched(rpc, handle, turns, attempt) || digest(await assignmentTurns(rpc, handle)) !== digest(turns)
    || !valid()) throw Error(uncertain);
  if (attempt.resume && handle.reservation.target.kind === "execute"
    && !removeIfUnchanged(capacityFile(directory), capacityToken(attempt))) throw Error("Resume capacity ownership unverified");
  if (!changeIfUnchanged(path, text, "observed " + digest(attempt))) throw Error(uncertain);
}
