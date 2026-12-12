import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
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
import { writeRecord, type RecordPlan, type StoreWrite, type WriteOptions } from "./write";

export interface Intent {
  session: string | undefined;
  actor?: SessionActor;
  command: string;
  args: unknown;
}

export interface OutboxEntry extends Intent {
  n: number;
  queuedAt: string;
  refused?: string;
  blocked?: string;
}

export const UNREADABLE: RecordPlan = () => ({ refused: "this queued change can't be read; drop it" });

// A runner may do its own network step before it plans (a queued tick pushes its commit first); when that
// can't reach origin the entry stays queued.
export type IntentRun = RecordPlan | { offline: string };
export type IntentRunners = Readonly<Record<string, (args: unknown) => IntentRun>>;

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
  if (options.boardSession && (!intent.actor || !sameSession(options.boardSession.own, intent.actor.ref))) {
    return { kind: "refused", reason: "new change belongs to another session" };
  }
  if (!plan && !Object.hasOwn(runners, intent.command)) return { kind: "invalid", problems: [`no runner for ${intent.command} intents`] };
  const flushed = await flushOutbox(port, dir, runners, options);
  const lost = boardRefusal(options);
  if (lost) return { kind: "refused", reason: lost };
  const run = plan ?? runners[intent.command]?.(intent.args);
  if (!run) return { kind: "invalid", problems: [`no runner for ${intent.command} intents`] };
  const written = flushed.kind === "offline" || typeof run !== "function" ? { kind: "offline" as const } : await writeRecord(port, run, options);
  if (written.kind !== "offline") return written;
  const reason = boardRefusal(options);
  if (reason) return { kind: "refused", reason };
  queueIntent(dir, intent, now);
  return { kind: "queued", pending: listOutbox(dir).length };
}

export function queueIntent(dir: string, intent: Intent, now: Date): number {
  mkdirSync(dir, { recursive: true });
  const entry = (n: number): string => JSON.stringify({ n, ...intent, queuedAt: now.toISOString() });
  for (let n = nextNumber(dir); Number.isSafeInteger(n); n += 1) {
    if (createExclusive(entryFile(dir, n), entry(n), randomUUID())) return n;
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
    if (entry.refused !== undefined || entry.blocked || !Object.hasOwn(runners, entry.command)) continue;
    const file = entryFile(dir, entry.n);
    if (readIfPresent(file) !== text) continue;
    const runner = runners[entry.command];
    if (!runner) continue;
    if (boardRefusal(options)) break;
    const run = runner(entry.args);
    if (run === UNREADABLE) continue;
    const written = typeof run === "function" ? await writeRecord(port, run, options) : ({ kind: "offline" } as const);
    if (written.kind === "offline") return { kind: "offline", pending: listOutbox(dir).length };
    if (written.kind === "failed") break;
    if (written.kind === "landed" || written.kind === "unchanged") {
      removeIfUnchanged(file, text);
      sent += 1;
      continue;
    }
    const marked = { ...entry, refused: refusalOf(written) };
    if (changeIfUnchanged(file, text, JSON.stringify(marked))) refused.push(marked);
  }
  return { kind: "flushed", sent, refused, pending: listOutbox(dir).length };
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
    || data.blocked !== undefined || (data.actor !== undefined && !readActor(data.actor))
    || (data.refused !== undefined && typeof data.refused !== "string") || (data.session !== undefined && typeof data.session !== "string")) {
    return { text, entry: { n, session: undefined, command: "", args: undefined, queuedAt: "", blocked: "invalid queue entry" } };
  }
  const session = typeof data.session === "string" ? data.session : undefined;
  const entry: OutboxEntry = { ...data, n, session, command: data.command, args: data.args, queuedAt: data.queuedAt };
  const blocked = replayProblem(entry, sources);
  return { text, entry: blocked ? { ...entry, blocked } : entry };
}
