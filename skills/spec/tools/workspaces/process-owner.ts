import { hostname } from "node:os";
import { basename } from "node:path";
import { isRecord } from "../core/frontmatter";
import { probeProcess } from "../core/pid-file";
import { systemRunner, type Runner } from "../core/run";

// The process that left something behind, and who shared its group at that moment.
export interface Owner {
  host: string;
  pid: number;
  group: number;
  started: string;
  peers: string[];
}

interface ProcessRow { group: number; parent: number; started: string; command: string }
export type ProcessTable = ReadonlyMap<number, ProcessRow>;

export type OwnerState = { kind: "held"; reason: string } | { kind: "abandoned" };

// `exact`: start times are stored by the kernel and orphans always go to PID 1. True on macOS. Linux derives
// start times from the clock and can hand an orphan to another process of the same group.
export interface Self { host: string; pid: number; exact: boolean }

const self = (): Self => ({ host: hostname(), pid: process.pid, exact: process.platform === "darwin" });
const held = (reason: string): OwnerState => ({ kind: "held", reason });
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

export function ownerState(owner: Owner, rows: ProcessTable | undefined, checker: Self): OwnerState {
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
export function ownerNow(owner: Owner, runner: Runner = systemRunner): OwnerState {
  const rows = processTable(runner);
  const state = ownerState(owner, rows, self());
  if (state.kind === "held" || rows?.has(owner.pid) || probeProcess(owner.pid) === "gone") return state;
  return held(`process ${owner.pid} cannot be verified`);
}

export function isOwner(value: unknown): value is Owner {
  return isRecord(value) && typeof value.host === "string" && Number.isSafeInteger(value.pid) && Number(value.pid) > 1
    && Number.isSafeInteger(value.group) && Number(value.group) > 0 && typeof value.started === "string" && Number.isFinite(Date.parse(value.started))
    && Array.isArray(value.peers) && value.peers.every(peer => typeof peer === "string");
}
