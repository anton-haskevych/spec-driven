import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Runner } from "../../core/run";
import { sameSession, sameSource } from "../identity";
import type { SessionRef } from "../sessions";
import { pickupFile } from "./pickup-state";
import type { planningSelection } from "./planning-entry-native";
import type { PlanningScope } from "./planning-evidence";

type Location = Pick<PlanningScope, "cwd" | "original" | "spec">;
export type PrepPin = Location & {
  source: string; originKey: string; root: string; revision: string; endpoint: string;
  sender: SessionRef; approval: string;
};
type FirstTurn = { turn: string; message: string };
interface Attempt {
  schema: 1;
  id: string;
  pin: PrepPin;
  receiver?: SessionRef;
  acknowledged?: string;
  first?: FirstTurn;
}

function files(scope: Location, runner: Runner) {
  const key = Bun.CryptoHasher.hash("sha256", scope.spec, "hex");
  return [pickupFile(scope.original, runner) + ".prep-" + key, pickupFile(scope.cwd, runner) + ".prep"] as const;
}

function read(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw Error("Unsafe prep reservation");
  return readIfPresent(file);
}

function load(paths: readonly string[]) {
  const [a, b] = paths.map(read);
  if (a !== b) throw Error("Incomplete prep reservation");
  if (a === undefined) return;
  const data = parseJson(a);
  if (!isRecord(data) || data.schema !== 1 || typeof data.id !== "string" || !data.id.trim() || !isRecord(data.pin))
    throw Error("Invalid prep reservation");
  return { data, text: a };
}

export function reservePrep(pin: PrepPin, runner: Runner) {
  const [child, clone] = files(pin, runner);
  const attempt: Attempt = { schema: 1, id: crypto.randomUUID(), pin };
  const text = JSON.stringify(attempt);
  if (!createExclusive(child, text, attempt.id)) return;
  if (createExclusive(clone, text, attempt.id)) return attempt;
  if (!removeIfUnchanged(child, text)) throw Error("Incomplete prep reservation");
}

export function reservedPrep(pin: PrepPin, runner: Runner): Attempt | undefined {
  const saved = load(files(pin, runner));
  if (!saved) return;
  return decode(saved.data, pin);
}

function decode(data: Record<string, unknown>, pin: PrepPin) {
  const attempt: Attempt = { schema: 1, id: String(data.id), pin };
  if (isRecord(data.receiver) && typeof data.receiver.id === "string" && data.receiver.id.trim())
    attempt.receiver = { source: pin.sender.source, id: data.receiver.id };
  if (typeof data.acknowledged === "string" && data.acknowledged.trim()) attempt.acknowledged = data.acknowledged;
  if (isRecord(data.first) && typeof data.first.turn === "string" && typeof data.first.message === "string")
    attempt.first = { turn: data.first.turn, message: data.first.message };
  if ((attempt.first && attempt.acknowledged && attempt.first.turn !== attempt.acknowledged) || !isDeepStrictEqual(attempt, data)) throw Error("Prep reservation changed");
  return attempt;
}

export function advancePrep(attempt: Attempt, update: { receiver: SessionRef } | { acknowledged: string } | { first: FirstTurn }, runner: Runner) {
  if ("receiver" in update) {
    if (attempt.receiver || !sameSource(update.receiver.source, attempt.pin.sender.source)
      || sameSession(update.receiver, attempt.pin.sender)) return false;
  } else if (!attempt.receiver || attempt.first) return false;
  else if ("acknowledged" in update) {
    if (attempt.acknowledged || !update.acknowledged.trim()) return false;
  } else if (!update.first.turn.trim() || !update.first.message.trim()
    || (attempt.acknowledged && attempt.acknowledged !== update.first.turn)) return false;
  const saved = JSON.stringify(attempt);
  const next = JSON.stringify({ ...attempt, ...update });
  // A torn update keeps both locations unavailable until reconciled.
  if (!files(attempt.pin, runner).every(file => changeIfUnchanged(file, saved, next))) return false;
  Object.assign(attempt, update);
  return true;
}

type Selection = NonNullable<Awaited<ReturnType<typeof planningSelection>>>;

export function prepAuthorReceipt(selected: Selection, runner: Runner, seed?: { source: string; originKey: string }) {
  const { scope, endpoint, turns, message, skillPath } = selected;
  const { author, ...location } = scope;
  const saved = load(files(location, runner));
  if (!saved) return;
  const pin = saved.data.pin;
  if (!seed || !isRecord(pin) || !isRecord(pin.sender) || typeof pin.sender.id !== "string"
    || typeof pin.approval !== "string" || !/^[a-f0-9]{64}$/.test(pin.approval)
    || !selected.fresh || skillPath !== scope.root + "/skills/spec/SKILL.md") throw Error("Invalid prep binding");
  const sender = { source: author.source, id: pin.sender.id };
  const expected: PrepPin = { cwd: location.cwd, original: location.original, spec: location.spec, source: seed.source,
    originKey: seed.originKey, root: location.root, revision: location.revision, endpoint, sender, approval: pin.approval };
  const attempt = decode(saved.data, expected);
  if (!attempt?.receiver || !sameSession(attempt.receiver, author) || sameSession(sender, author)
    || !isDeepStrictEqual(attempt.first, { turn: turns[0], message })) throw Error("Wrong prep author");
  return saved.text;
}
