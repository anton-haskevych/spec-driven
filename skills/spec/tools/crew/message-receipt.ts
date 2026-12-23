import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { digest } from "../core/digest";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import type { SendAttempt, SendLookup } from "../runtime/worker-host";
import { exitedPreparation, identifyLauncher, retireLauncher, type Launcher } from "../workspaces/interrupted-launch";
import { settleResumeToken } from "./capacity-lock";
import type { prepareResume } from "./resume-admission";
import { messageFile, observedMessage } from "./worker-followup";
import { bootstrapPin, type WorkerHandle } from "./worker-ownership";

type Attempt = SendAttempt & {
  prepared?: true;
  fifo?: true;
  owner: string;
  controller: string;
  sender: Launcher;
  submitted?: true;
};
const uncertain = "Delivery unconfirmed. Preserve the worker and check again on the next crew observation. Do not resend.";
const owner = (handle: WorkerHandle) => bootstrapPin(handle.reservation, handle.session, handle.turn);
const capacityToken = (attempt: Attempt) => "resume-" + digest([attempt.owner, attempt.sender.nonce]);

// What stays the same from the first save until somebody has seen the message.
const observed = ({ prepared, accepted, submitted, ...identity }: Attempt) => "observed " + digest(identity);

function encode(attempt: Attempt) {
  return JSON.stringify({ attempt, checksum: digest(attempt) });
}

function isAttempt(value: unknown, handle: WorkerHandle): value is Attempt {
  return isRecord(value) && value.owner === owner(handle) && typeof value.resume === "boolean"
    && isRecord(value.sender) && value.sender.launchKey === handle.reservation.launchKey
    && [value.input, value.controller, value.boundary, value.turns].every(part => typeof part === "string" && /^[a-f0-9]{64}$/.test(part));
}

function decode(text: string, handle: WorkerHandle): Attempt {
  const record = parseJson(text);
  if (!isRecord(record) || record.checksum !== digest(record.attempt) || !isAttempt(record.attempt, handle)) throw Error(uncertain);
  return record.attempt;
}

interface Sending {
  handle: WorkerHandle;
  controller: string;
  runner: Runner;
  previous: string | undefined;
  check(): void;
  admit?: Awaited<ReturnType<typeof prepareResume>>;
}

// Saves what is about to be sent, before it is. The returned receipt takes what is known afterwards.
export function reserveMessage({ handle, controller, runner, previous, check, admit }: Sending, sending: SendAttempt) {
  const { repository, launchKey } = handle.reservation;
  const sender = identifyLauncher(repository, launchKey, runner);
  if (!sender) throw Error("Cannot verify message sender and input");
  const { resume, turns, boundary, input } = sending;
  const attempt: Attempt = { ...(admit && { fifo: true }), sender, controller, owner: owner(handle), input, turns, boundary, resume };
  const path = messageFile(handle.reservation);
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
  const write = (next: string) => { if (changeIfUnchanged(path, current, next)) current = next; };
  return {
    note(evidence: Pick<Attempt, "submitted" | "accepted">) { write(encode(Object.assign(attempt, evidence))); },
    // The host saw it arrive.
    delivered() { write(observed(attempt)); },
    // The host proved that it never arrived, so the worker can be told again or closed.
    withdraw() { if (previous === undefined) removeIfUnchanged(path, current); else write(previous); },
  };
}

interface Settling {
  directory: string;
  runner: Runner;
  // Whether this session still controls the run the worker belongs to.
  current(): boolean;
  find(attempt: SendAttempt): Promise<SendLookup>;
}

// An unconfirmed message is looked up once its sender is gone. It throws while nobody can tell whether it arrived.
export async function settleMessage(handle: WorkerHandle, { directory, runner, current, find }: Settling) {
  if (observedMessage(handle.reservation) !== null) return;
  const path = messageFile(handle.reservation);
  const text = readIfPresent(path);
  if (!text) throw Error(uncertain);
  const attempt = decode(text, handle);
  const valid = () => current() && readIfPresent(path) === text;
  if (!valid()) throw Error(uncertain);
  const { repository, target } = handle.reservation;
  const marker = join(repository, "spec-board", "workspace.legacy-" + attempt.sender.pid + "-" + attempt.sender.nonce);
  if (attempt.sender.pid !== process.pid && lstatSync(marker, { throwIfNoEntry: false })
    && !retireLauncher(repository, attempt.sender, runner, valid, [])) throw Error(uncertain + " Sender still active or disputed.");
  const { prepared, accepted, submitted } = attempt;
  if (prepared) {
    // The send comes after this mark is gone, so a sender that left it behind sent nothing.
    if (!attempt.fifo || !attempt.resume || submitted || accepted || target.kind !== "execute" || !exitedPreparation(repository, attempt.sender, runner)) throw Error(uncertain);
  } else {
    if ((await find(attempt)).kind !== "found" || !valid()) throw Error(uncertain);
    if (attempt.resume && !attempt.fifo && target.kind === "execute" && !settleResumeToken(directory, capacityToken(attempt)))
      throw Error("Resume capacity ownership unverified");
  }
  if (!valid() || !changeIfUnchanged(path, text, observed(attempt))) throw Error(uncertain);
}
