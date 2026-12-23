import { controllerHold } from "./controller-write";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged, tryLock } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { sameSession } from "../runtime/identity";
import type { SourceRef } from "../runtime/sessions";
import { boardRefusal } from "../sessions/board-writer";
import { readActor, sameActor, type SessionActor } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { isPlainObject, parseDoc } from "./document";
import { replayProblem } from "./intent-actor";
import type { RecordPort } from "./ref";
import { firstPush, reconcileAttempt, trackPush, type Attempt } from "./replay";
import { writeRecord, type PreparedPlan, type RecordPlan, type StoreWrite, type WriteOptions } from "./write";

export interface Intent {
  session: string | undefined;
  actor?: SessionActor;
  command: string;
  args: unknown;
}

export interface OutboxEntry extends Intent {
  attempt?: Attempt;
  n: number;
  queuedAt: string;
  refused?: string;
  // Refused for now and tried again. An older version leaves every refused entry alone, so it can't push this one.
  waits?: true;
  blocked?: string;
}

export const UNREADABLE: RecordPlan = () => ({ refused: "this queued change can't be read; drop it" });

// A runner may do its own network step before it plans (a queued tick pushes its commit first); when that
// can't reach origin the entry stays queued.
export type IntentRun = PreparedPlan | { offline: string };
export type IntentRunner<T = IntentRun> = (args: unknown, managed?: boolean, originalActor?: SessionActor) => T;
export type IntentRunners = Readonly<Record<string, IntentRunner>>;

export type RecordWrite = Exclude<StoreWrite, { kind: "offline" }> | { kind: "queued"; pending: number };

export type Flush = { kind: "flushed"; sent: number; refused: OutboxEntry[]; pending: number } | { kind: "offline" | "busy"; pending: number };

export const OUTBOX_LOCK = "flush.lock";
// Longer than a flush can take (each write: up to 5 attempts of a 10 s network call).
const CRASHED_LOCK_MS = 10 * 60_000;
const ENTRY = /^(\d+)\.json$/;

export function outboxDir(commonDir: string): string {
  return stateDirIn(commonDir, "outbox");
}

// `plan` stands in for the intent's runner when the caller wants to watch what its own plan saw.
export async function sendIntent(port: RecordPort, dir: string, intent: Intent, runners: IntentRunners, options: WriteOptions, now: Date, plan?: RecordPlan): Promise<RecordWrite> {
  const problem = boardRefusal(options) ?? replayProblem(intent, options.boardSession?.sources);
  if (problem) return { kind: "refused", reason: problem };
  if ("attempt" in intent) return { kind: "refused", reason: "a new change cannot supply push evidence" };
  if (options.boardSession && (!intent.actor || !sameSession(options.boardSession.own, intent.actor.ref))) {
    return { kind: "refused", reason: "new change belongs to another session" };
  }
  if (!plan && !Object.hasOwn(runners, intent.command)) return { kind: "invalid", problems: [`no runner for ${intent.command} intents`] };
  const original = options.boardSession ? structuredClone(intent) : intent;
  const flushed = await flushOutbox(port, dir, runners, options);
  const lost = boardRefusal(options);
  if (lost) return { kind: "refused", reason: lost };
  if (!isDeepStrictEqual(original, intent)) return { kind: "refused", reason: "record change replaced during replay" };
  const run = plan ?? runners[intent.command]?.(intent.args, undefined, intent.actor);
  if (!run) return { kind: "invalid", problems: [`no runner for ${intent.command} intents`] };
  if (flushed.kind !== "offline" && typeof run === "function") {
    const tracked = options.boardSession && firstPush(port, original, {
      current: () => isDeepStrictEqual(original, intent) && !boardRefusal(options),
      reserve: (attempt) => reserveEntry(dir, { ...original, attempt }, now),
    });
    const written = await writeRecord(tracked?.port ?? port, run, options);
    if (written.kind !== "offline") return written;
    if (tracked?.pending()) return { kind: "queued", pending: listOutbox(dir).length };
  }
  const reason = boardRefusal(options);
  if (reason) return { kind: "refused", reason };
  const held = controllerHold();
  if (held) {
    const saved = reserveEntry(dir, { ...original, refused: held }, now);
    return { kind: "refused", reason: held + " Saved as #" + saved.n };
  }
  queueIntent(dir, original, now);
  return { kind: "queued", pending: listOutbox(dir).length };
}

export function queueIntent(dir: string, intent: Intent, now: Date): number {
  return reserveEntry(dir, intent, now).n;
}

function reserveEntry(dir: string, intent: Intent & { attempt?: Attempt; refused?: string }, now: Date) {
  mkdirSync(dir, { recursive: true });
  for (let n = nextNumber(dir); Number.isSafeInteger(n); n += 1) {
    const file = entryFile(dir, n);
    const text = JSON.stringify({ ...intent, n, queuedAt: now.toISOString() });
    if (createExclusive(file, text, randomUUID())) return { file, text, n };
  }
  throw Error("outbox entry number exhausted");
}

export function listOutbox(dir: string, sources?: readonly SourceRef[]): OutboxEntry[] {
  return snapshots(dir, sources).map(({ entry }) => entry);
}

interface Snapshot {
  entry: OutboxEntry;
  text: string;
}

function snapshots(dir: string, sources?: readonly SourceRef[]): Snapshot[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => ENTRY.test(name))
    .map((name) => readEntry(dir, name, sources))
    .filter((row): row is Snapshot => row !== undefined)
    .toSorted((a, b) => a.entry.n - b.entry.n);
}

export function dropEntry(dir: string, n: number): boolean {
  const file = entryFile(dir, n);
  const text = readIfPresent(file);
  return text !== undefined && removeIfUnchanged(file, text);
}

export function refusedFor(entries: readonly OutboxEntry[], actor: SessionActor | undefined): OutboxEntry[] {
  return entries.filter((entry) => {
    if (entry.blocked || entry.refused === undefined) return false;
    if (!actor || !entry.session) return !actor && !entry.session;
    return sameActor(entry.actor ?? { ref: legacyClaudeRef(entry.session), host: actor.host }, actor);
  });
}

export async function flushOutbox(port: RecordPort, dir: string, runners: IntentRunners, options: WriteOptions): Promise<Flush> {
  if (!existsSync(dir)) return { kind: "flushed", sent: 0, refused: [], pending: 0 };
  const lock = join(dir, OUTBOX_LOCK);
  if (!takeLock(lock)) return { kind: "busy", pending: listOutbox(dir).length };
  try {
    return await flushUnderLock(port, dir, runners, options);
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

async function flushUnderLock(port: RecordPort, dir: string, runners: IntentRunners, options: WriteOptions): Promise<Flush> {
  let sent = 0;
  const refused: OutboxEntry[] = [];
  for (const { entry, text } of snapshots(dir, options.boardSession?.sources)) {
    if ((entry.refused !== undefined && !entry.waits && !olderReaderRefused(entry.refused)) || entry.blocked || !Object.hasOwn(runners, entry.command)) continue;
    const file = entryFile(dir, entry.n);
    if (readIfPresent(file) !== text) continue;
    const runner = runners[entry.command];
    if (!runner) continue;
    if (boardRefusal(options)) break;
    const managed = !!options.boardSession && !!entry.actor;
    if (entry.attempt && !managed) continue;
    const snapshot = { file, entry, text };
    const prepare = () => runner(entry.args, managed, entry.actor);
    const written = managed ? await replayManaged(port, snapshot, prepare, options)
      : await replayLegacy(port, prepare(), options);
    if (!written) continue;
    if (written.kind === "offline") return { kind: "offline", pending: listOutbox(dir).length };
    if (written.kind === "failed" || boardRefusal(options)) break;
    if (written.kind === "landed" || written.kind === "unchanged") {
      if (removeIfUnchanged(file, snapshot.text)) sent += 1;
      continue;
    }
    const { waits: _before, ...change } = entry;
    const marked: OutboxEntry = { ...change, refused: refusalOf(written), ...(written.kind === "refused" && written.waits && { waits: written.waits }) };
    if ((marked.refused !== entry.refused || marked.waits !== entry.waits) && changeIfUnchanged(file, snapshot.text, JSON.stringify(marked))) refused.push(marked);
  }
  return { kind: "flushed", sent, refused, pending: listOutbox(dir).length };
}

// An older session sharing this clone says this of a spec whose layout it can't read, so the change is tried again.
function olderReaderRefused(reason: string): boolean {
  return reason.endsWith(" is not on the board");
}

async function replayLegacy(port: RecordPort, run: IntentRun, options: WriteOptions): Promise<StoreWrite | undefined> {
  if (run === UNREADABLE) return;
  return typeof run === "function" ? writeRecord(port, run, options) : { kind: "offline", reason: run.offline };
}

async function replayManaged(port: RecordPort, snapshot: Snapshot & { file: string }, prepare: () => IntentRun, options: WriteOptions) {
  const { file, entry } = snapshot;
  const tracked = trackPush(port, entry, (attempt, lease) => {
    const replacement = JSON.stringify({ ...entry, attempt });
    const failed = { kind: "failed", reason: "queued change or writer changed before push" } as const;
    if (!changeIfUnchanged(file, snapshot.text, replacement)) return failed;
    snapshot.text = replacement;
    return !boardRefusal(options) && readIfPresent(file) === replacement ? port.push(attempt.commit, lease) : failed;
  });
  let run: IntentRun | undefined;
  const written = await writeRecord(tracked, (view) => {
    const previous = entry.attempt && reconcileAttempt(port, view.tip, entry, entry.attempt);
    if (previous) return previous;
    if (boardRefusal(options) || readIfPresent(file) !== snapshot.text) {
      return { kind: "failed", reason: "queued change or writer changed" };
    }
    run ??= prepare();
    if (run === UNREADABLE) return { kind: "failed", reason: "unknown queued change" };
    return typeof run === "function" ? run(view) : { kind: "offline", reason: run.offline };
  }, options);
  return run === UNREADABLE ? undefined : written;
}

function refusalOf(written: Exclude<StoreWrite, { kind: "landed" | "unchanged" | "offline" | "failed" }>): string {
  if (written.kind === "refused") return written.reason;
  if (written.kind === "invalid") return written.problems.join("; ");
  return `${written.path} changed since it was read`;
}

function takeLock(lock: string): boolean {
  if (tryLock(lock)) return true;
  if (!existsSync(lock) || Date.now() - statSync(lock).mtimeMs < CRASHED_LOCK_MS) return false;
  rmSync(lock, { recursive: true, force: true });
  return tryLock(lock);
}

function nextNumber(dir: string): number {
  const numbers = readdirSync(dir).map((name) => Number(ENTRY.exec(name)?.[1])).filter(Number.isSafeInteger);
  return numbers.reduce((max, n) => Math.max(max, n), 0) + 1;
}

function entryFile(dir: string, n: number): string {
  return join(dir, `${n}.json`);
}

function readEntry(dir: string, name: string, sources?: readonly SourceRef[]): Snapshot | undefined {
  const text = readIfPresent(join(dir, name));
  if (text === undefined) return;
  const n = Number(name.slice(0, -5));
  const data = parseDoc(text);
  if (!isPlainObject(data) || data.n !== n || !Number.isSafeInteger(n) || name !== `${n}.json` || typeof data.command !== "string" || typeof data.queuedAt !== "string"
    || (data.waits !== undefined && data.waits !== true) || data.blocked !== undefined || (data.actor !== undefined && !readActor(data.actor))
    || (data.refused !== undefined && typeof data.refused !== "string") || (data.session !== undefined && typeof data.session !== "string")) {
    return { text, entry: { n, session: undefined, command: "", args: undefined, queuedAt: "", blocked: "invalid queue entry" } };
  }
  const session = typeof data.session === "string" ? data.session : undefined;
  const entry: OutboxEntry = { ...data, n, session, command: data.command, args: data.args, queuedAt: data.queuedAt };
  const blocked = replayProblem(entry, sources);
  return { text, entry: blocked ? { ...entry, blocked } : entry };
}
