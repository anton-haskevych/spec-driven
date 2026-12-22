import { existsSync, readdirSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { probeProcess } from "../core/pid-file";
import { systemRunner, type Runner } from "../core/run";
import { writeAtomically } from "../core/session-state";

// The process that made a lock, and who shared its group at that moment.
export interface Owner {
  host: string;
  pid: number;
  group: number;
  started: string;
  peers: string[];
  command?: string;
}

interface ProcessRow { group: number; parent: number; started: string; command: string }
export type ProcessTable = ReadonlyMap<number, ProcessRow>;

export type LockState = { kind: "held"; reason: string } | { kind: "abandoned" };

// `exact`: start times are stored by the kernel and orphans always go to PID 1. True on macOS. Linux derives
// start times from the clock and can hand an orphan to another process of the same group.
export interface Self { host: string; pid: number; exact: boolean }

const PREFIX = "lock-owner-";
const NONCE = "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
export const OWNER_FILE = new RegExp(`^${PREFIX}${NONCE}\\.json$`);

export const EXCLUSIVE = "workspace.lock";
export const LEGACY = "workspace.legacy-";
const LEASE = new RegExp(`^(${LEGACY}([1-9]\\d*)-(${NONCE}))(\\.lock|\\.tmp-${NONCE})?$`);
const TOKEN = new RegExp(`^(${NONCE})(?:\\||$)`);

const self = (): Self => ({ host: hostname(), pid: process.pid, exact: process.platform === "darwin" });
const held = (reason: string): LockState => ({ kind: "held", reason });
const mark = (pid: number, row: ProcessRow) => pid + ":" + row.started;

export function processTable(runner: Runner = systemRunner): ProcessTable | undefined {
  const read = runner.run(["ps", "-axo", "pid=,pgid=,ppid=,lstart=,comm="], { env: { LC_ALL: "C", TZ: "UTC" }, timeoutMs: 5000 });
  if (read.code !== 0 || read.stderr.trim()) return;
  const rows = new Map<number, ProcessRow>();
  for (const line of read.stdout.trim().split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+? \d\d:\d\d:\d\d \d{4})(?:\s+(.*))?$/.exec(line);
    if (!m?.[4] || rows.has(Number(m[1])) || !Number.isFinite(Date.parse(m[4]))) return;
    rows.set(Number(m[1]), { group: Number(m[2]), parent: Number(m[3]), started: m[4].trim(), command: basename(m[5]?.trim() ?? "") });
  }
  return rows.has(process.pid) ? rows : undefined;
}

function ancestors(rows: ProcessTable, pid: number): number[] {
  const chain: number[] = [];
  for (let at = rows.get(pid)?.parent; at && !chain.includes(at); at = rows.get(at)?.parent) chain.push(at);
  return chain;
}

// A peer cannot have been started by this process. An orphan as young as we are might have been.
export function ownerIn(rows: ProcessTable, pid = process.pid): Owner | undefined {
  const own = rows.get(pid);
  if (!own) return;
  const above = ancestors(rows, pid);
  const peers = [...rows].filter(([other, row]) => other !== pid && row.group === own.group && !ancestors(rows, other).includes(pid)
    && (row.parent !== 1 || above.includes(other) || Date.parse(row.started) < Date.parse(own.started)));
  return { host: hostname(), pid, group: own.group, started: own.started, peers: peers.map(([other, row]) => mark(other, row)) };
}

// Someone else in the group started it, so it is not left over from the owner.
function startedByPeer(owner: Owner, rows: ProcessTable, pid: number): boolean {
  return ancestors(rows, pid).some(at => {
    const row = rows.get(at);
    return at > 1 && !!row && owner.peers.includes(mark(at, row));
  });
}

export function lockState(owner: Owner | undefined, rows: ProcessTable | undefined, checker: Self): LockState {
  if (!owner) return held("no record of who left it");
  const { pid, group, started, peers } = owner;
  if (owner.host !== checker.host) return held("left by a process on another computer (" + owner.host + ")");
  if (!rows) return held("the process list cannot be read");
  const current = rows.get(pid);
  if (current && (!checker.exact || current.started === started)) return held(`process ${pid} is still running`);
  // A number is given out again only once its old process group is empty.
  const leader = rows.get(group);
  if (checker.exact && leader && Date.parse(leader.started) > Date.parse(started)) return { kind: "abandoned" };
  for (const [other, row] of rows) {
    if (other === checker.pid || other === pid || ancestors(rows, other).includes(checker.pid)) continue;
    if (row.group !== group && (current || row.parent !== pid)) continue;
    if (peers.includes(mark(other, row)) || (checker.exact && startedByPeer(owner, rows, other))) continue;
    return held(`left by process ${pid}, which has ended · process ${other} it started is still running (${row.command || "unknown command"})`);
  }
  return { kind: "abandoned" };
}

// A process hidden from the list is not gone.
export function ownerNow(owner: Owner, runner: Runner = systemRunner): LockState {
  const rows = processTable(runner);
  const state = lockState(owner, rows, self());
  if (state.kind === "held" || rows?.has(owner.pid) || probeProcess(owner.pid) === "gone") return state;
  return held(`process ${owner.pid} cannot be verified`);
}

export function isOwner(value: unknown): value is Owner {
  return isRecord(value) && typeof value.host === "string" && Number.isSafeInteger(value.pid) && Number(value.pid) > 1
    && Number.isSafeInteger(value.group) && Number(value.group) > 0 && typeof value.started === "string" && Number.isFinite(Date.parse(value.started))
    && Array.isArray(value.peers) && value.peers.every(peer => typeof peer === "string")
    && (value.command === undefined || typeof value.command === "string");
}

const ownerFile = (dir: string, nonce: string) => join(dir, PREFIX + nonce + ".json");

// Only the command's own words. Its arguments can quote people.
function commandName(argv = process.argv.slice(2)): string {
  const words = argv.slice(argv.lastIndexOf("--") + 1);
  const end = words.findIndex(word => !/^[a-z][a-z-]*$/.test(word));
  return words.slice(0, Math.min(2, end < 0 ? words.length : end)).join(" ");
}

let own: Owner | undefined;

// Written before the lock it describes, under the lock's nonce, which no other process ever uses.
// Without a readable process list the lock is taken anyway, and then nobody can clear it.
export function recordOwner(dir: string, nonce: string): void {
  try {
    const rows = own ? undefined : processTable();
    own ??= rows && ownerIn(rows);
    if (own) writeAtomically(ownerFile(dir, nonce), JSON.stringify({ ...own, command: commandName() }));
  } catch { /* the lock holds without a record */ }
}

export function forgetOwner(dir: string, nonce: string): void {
  rmSync(ownerFile(dir, nonce), { force: true });
}

// Versions before 2.98 recorded crew passes only, as pass-<run>-<nonce>.
export function ownerOfLock(dir: string, nonce: string): Owner | undefined {
  const saved = parseJson(readIfPresent(ownerFile(dir, nonce)) ?? "");
  if (isOwner(saved)) return saved;
  const older = readdirSync(dir).find(name => name.startsWith("pass-") && name.endsWith("-" + nonce));
  const pass = older ? parseJson(readIfPresent(join(dir, older)) ?? "") : undefined;
  return isRecord(pass) && isRecord(pass.launcher) && pass.launcher.nonce === nonce && isOwner(pass.launcher) ? pass.launcher : undefined;
}

const running = new Set<string>();

// Admission asks many times a second, so a process seen running is only probed from then on.
export function recordedState(dir: string, nonce: string): LockState {
  const owner = ownerOfLock(dir, nonce);
  if (!owner) return lockState(owner, undefined, self());
  if (owner.host === hostname() && running.has(nonce) && probeProcess(owner.pid) === "alive") return held(`process ${owner.pid} is still running`);
  const state = ownerNow(owner);
  if (state.kind === "held" && probeProcess(owner.pid) === "alive") running.add(nonce);
  return state;
}

// A process stopped between two locks leaves a record that describes nothing.
export function dropSpentRecords(dir: string, inUse: (nonce: string) => boolean): void {
  for (const name of readdirSync(dir)) {
    const nonce = new RegExp(`^(?:${PREFIX}(${NONCE})\\.json|pass-[a-f0-9]{64}-(${NONCE}))$`).exec(name);
    const id = nonce?.[1] ?? nonce?.[2];
    if (!id || inUse(id)) continue;
    const owner = ownerOfLock(dir, id);
    if (owner?.host === hostname() && probeProcess(owner.pid) === "gone") rmSync(join(dir, name), { force: true });
  }
}

interface Lease { nonce: string; token?: string; pid?: number }

// A lock made by one command carries that command's nonce in its name or its token. A sealed publication has neither.
function leaseOf(dir: string, name: string): Lease | undefined {
  const file = LEASE.exec(name);
  if (file?.[4]) return { nonce: file[3]!, pid: Number(file[2]) };
  const token = readIfPresent(join(dir, name));
  const nonce = token === undefined ? undefined : TOKEN.exec(token)?.[1];
  if (!nonce || (file && file[3] !== nonce)) return;
  return { nonce, token, ...(file && { pid: Number(file[2]) }) };
}

// Whether a lock could be cleared. For checks that only look.
export function leaseState(dir: string, name: string): LockState {
  const lease = leaseOf(dir, name);
  if (!lease && !existsSync(join(dir, name))) return { kind: "abandoned" };
  if (!lease) return held(readIfPresent(join(dir, name))?.startsWith("publish-")
    ? "a publication is running or was stopped, and its own recovery finishes it" : "its content is not a lock this plugin wrote");
  const state = recordedState(dir, lease.nonce);
  if (state.kind === "abandoned" || !lease.pid || ownerOfLock(dir, lease.nonce)) return state;
  const alive = probeProcess(lease.pid) !== "gone";
  return held(alive ? `made by process ${lease.pid}` : `left by process ${lease.pid}, which has ended · nothing recorded what it started`);
}

const notices: string[] = [];

// What this process cleared since the last call, one line each.
export function takeClearedNotices(): string[] {
  return notices.splice(0);
}

function specIn(token = ""): string | undefined {
  const [, prefix, rest] = /^[^|]*\|(?:([a-z]+):)?(.*)$/.exec(token) ?? [];
  const fields = parseJson(rest ?? "");
  const spec: unknown = Array.isArray(fields) ? fields[prefix === "edit" ? 2 : 1] : undefined;
  return typeof spec === "string" ? spec : undefined;
}

// Clears a lock at the moment it would refuse a write. It is read twice, because a list of processes takes a while to read.
export function clearLease(dir: string, name: string): LockState {
  const state = leaseState(dir, name);
  const lease = leaseOf(dir, name);
  if (state.kind === "held" || !lease) return state;
  const again = recordedState(dir, lease.nonce);
  if (again.kind === "held") return again;
  const command = ownerOfLock(dir, lease.nonce)?.command;
  if (name === EXCLUSIVE) {
    if (lease.token === undefined || !removeIfUnchanged(join(dir, name), lease.token)) return held("another command is changing it");
  } else {
    // Nobody else ever uses this name, so its side files go with it.
    const base = LEASE.exec(name)![1]!;
    for (const file of readdirSync(dir)) if (LEASE.exec(file)?.[1] === base) rmSync(join(dir, file), { recursive: true, force: true });
  }
  const who = command === "trees prune" ? "a stopped cleanup" : command ? "a stopped `" + command + "`" : "a stopped command";
  notices.push(`Lock cleared: ${specIn(lease.token) ?? name} · left by ${who}. Nothing to do.`);
  dropSpentLeases(dir);
  return state;
}

export function dropSpentLeases(dir: string): void {
  const names = readdirSync(dir);
  const outer = readIfPresent(join(dir, EXCLUSIVE));
  dropSpentRecords(dir, nonce => !!outer?.startsWith(nonce) || names.some(name => LEASE.exec(name)?.[3] === nonce));
}
