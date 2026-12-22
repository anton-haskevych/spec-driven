import { isDeepStrictEqual } from "node:util";
import { systemRunner, type Runner } from "../../../../core/run";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../../crew/worker-observation";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../../../launch/request";
import { validStart } from "../../../../sessions/proc-starts";
import { sameSource } from "../../../../runtime/identity";
import { GENERATION } from "../../../../runtime/writer-contract";
import { pending } from "./crew-worker-read";
import { commandStream, trialCommand } from "./worker-command-stream";
import type { WorkerReads } from "../../../../runtime/codex/worker-observe";

interface Identity {
  pid: number;
  ppid: number;
  start: string;
  command: string;
}

// Controller input for the finite, non-detached process-tree.ts trial only.
// Pin the supervisor independently, before the worker writes any markers.
interface ProcessTrial {
  script: string;
  bun: string;
  itemId: string;
  processId: string | null;
  markers: readonly { key: string; depth: number; pid: number; ppid: number; at: string }[];
}

type Program = Pick<ProcessTrial, "script" | "bun">;
type Stream = ReturnType<typeof commandStream>;
interface Supervisor {
  handle: WorkerHandle;
  ancestor: Identity;
  runner: Runner;
}

function pid(value: number) {
  return Number.isInteger(value) && value > 1 && value <= 0x7fffffff;
}

function token(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && terminalWord(value);
}

function snapshot(runner: Runner, pids: number[]) {
  const result = runner.run(["ps", "-ww", "-o", "pid=,ppid=,lstart=,command=", "-p", pids.join(",")],
    { timeoutMs: 1000, env: { TZ: "UTC", LC_ALL: "C" } });
  if (result.code !== 0 || result.stderr || !result.stdout.trim()) return;
  const rows = new Map<number, Identity>();
  for (const line of result.stdout.trimEnd().split("\n")) {
    const match = /^\s*([1-9]\d*)\s+([1-9]\d*)\s+(\w{3} \w{3} +\d{1,2} \d\d:\d\d:\d\d \d{4})\s+(.+)$/.exec(line);
    if (!match) return;
    const [, id, parent, start, command] = match;
    const n = Number(id);
    if (!pids.includes(n) || rows.has(n) || !start || !validStart(start) || !command || !terminalWord(command)) return;
    rows.set(n, { pid: n, ppid: Number(parent), start, command });
  }
  return rows;
}

// Keep the live sample private. A deserialized receipt, a native processId or
// a worker's assertion of cleanup cannot substitute for observing the tree.
export class WorkerProcessReceipt {
  readonly #proof;
  private constructor(proof: Supervisor & { trial: ProcessTrial; tree: Identity[]; stream?: Stream }) {
    this.#proof = proof;
  }

  private static supervisor(worker: WorkerHandle, supervisor: Identity, runner: Runner) {
    try {
      const handle = structuredClone(worker);
      const ancestor = structuredClone(supervisor);
      if (!sameWorker(handle, worker) || !sameSource(handle.session.source, LOCAL_CODEX)
        || !GENERATION.test(handle.reservation.launchKey) || !pid(ancestor.pid)
        || !isDeepStrictEqual(snapshot(runner, [ancestor.pid])?.get(ancestor.pid), ancestor)) return;
      return { handle, ancestor, runner };
    } catch { return; }
  }

  static pin(worker: WorkerHandle, supervisor: Identity, runner: Runner) {
    const pinned = this.supervisor(worker, supervisor, runner);
    if (pinned) return (input: ProcessTrial) => this.capture(pinned, input);
  }

  static watch(worker: WorkerHandle, supervisor: Identity, runner: Runner, program: Program) {
    const pinned = this.supervisor(worker, supervisor, runner);
    if (pinned) return this.monitor(pinned, program, 3);
  }

  // Check the independent supervisor before sending anything, then recheck
  // against the same identity once the confirmed worker is known.
  static prepare(supervisor: Identity, runner: Runner, program: Program) {
    const ancestor = structuredClone(supervisor);
    if (!pid(ancestor.pid) || !isDeepStrictEqual(snapshot(runner, [ancestor.pid])?.get(ancestor.pid), ancestor)) return;
    return (handle: WorkerHandle) => this.watch(handle, ancestor, runner, program);
  }

  static self() {
    const self = snapshot(systemRunner, [process.pid])?.get(process.pid);
    if (self?.ppid === process.ppid) return self;
  }

  // In the disposable two-process trial this Bun controller itself is the
  // supervisor. Only its own live subprocess can supply the first marker.
  static supervise(worker: WorkerHandle, script: string) {
    const self = this.self();
    if (!self) return;
    const pinned = this.supervisor(worker, self, systemRunner);
    if (!pinned) return;
    const monitor = this.monitor(pinned, { script, bun: process.execPath }, 2);
    return {
      observe: monitor.observe,
      capture: (child: Bun.Subprocess, markers: ProcessTrial["markers"]) =>
        child.exitCode === null && !child.killed && child.pid === markers[0]?.pid
          ? monitor.capture(markers) : undefined,
    };
  }

  private static monitor(pinned: Supervisor, { bun, script }: Program, size: 2 | 3) {
    const stream = commandStream(pinned.handle, `${bun} ${script} ${pinned.handle.reservation.launchKey}`);
    let sampled = false;
    return {
      observe: stream.observe,
      state: stream.state,
      capture: (markers: ProcessTrial["markers"]) => {
        const start = stream.running();
        if (!start || sampled) return;
        sampled = true;
        return this.capture(pinned, { bun, script, markers, ...start }, stream, size);
      },
    };
  }

  private static capture(pinned: Supervisor, input: ProcessTrial, stream?: Stream, size: 2 | 3 = 3) {
    try {
      const { handle, ancestor, runner } = pinned;
      const trial = structuredClone(input);
      const { script, bun, itemId, processId, markers } = trial;
      const key = handle.reservation.launchKey;
      if (!checkoutPath(script) || !script.endsWith("/process-tree.ts") || !checkoutPath(bun)
        || !/^[\w./-]+$/.test(script) || !/^[\w./-]+$/.test(bun)
        || !token(itemId) || (processId !== null && !token(processId))
        || markers.length !== size) return;
      const ids = [ancestor.pid];
      for (const [depth, marker] of markers.entries()) {
        if (marker.depth !== depth || marker.key !== key || !pid(marker.pid) || ids.includes(marker.pid)
          || marker.ppid !== ids.at(-1) || new Date(marker.at).toISOString() !== marker.at) return;
        ids.push(marker.pid);
      }
      if (ids.includes(ancestor.ppid)) return;
      const live = snapshot(runner, ids);
      if (!live || !isDeepStrictEqual(live.get(ancestor.pid), ancestor)) return;
      const tree: Identity[] = [];
      let parentStart = Date.parse(ancestor.start + " UTC");
      for (const { pid, ppid, at, depth } of markers) {
        const row = live.get(pid);
        if (!row || row.ppid !== ppid || row.command !== `${bun} ${script} ${key}${depth ? " " + depth : ""}`) return;
        const start = Date.parse(row.start + " UTC");
        if (start < parentStart || (!depth && start === parentStart) || start > Date.parse(at)) return;
        parentStart = start;
        tree.push(row);
      }
      return new WorkerProcessReceipt({ ...pinned, trial, tree, stream });
    } catch { return; }
  }

  // A partial sample can report survivors, but cannot authorize a native write.
  static ownedTerminal(receipt: WorkerProcessReceipt, handle: WorkerHandle,
    item: Record<string, unknown>, terminal: Record<string, unknown>) {
    const { handle: saved, ancestor, trial, tree, runner, stream } = receipt.#proof;
    const { processId, itemId, command, cwd, osPid } = terminal;
    const expected = trial.bun + " " + trial.script + " " + saved.reservation.launchKey;
    if (!sameWorker(saved, handle) || !token(processId) || osPid !== null || cwd !== saved.reservation.cwd
      || command !== expected || itemId !== trial.itemId || item.id !== itemId || item.processId !== processId
      || !trialCommand(item, saved, expected) || item.status !== "failed"
      || (stream ? !stream.confirms(item) : trial.processId !== processId)) return;
    const original = [ancestor, ...tree];
    const live = snapshot(runner, original.map(row => row.pid));
    if (live && original.every(row => isDeepStrictEqual(live.get(row.pid), row))) return processId;
  }

  static async check(receipt: WorkerProcessReceipt | undefined, handle: WorkerHandle,
    signal: AbortSignal, actions: readonly Record<string, unknown>[],
    activity?: WorkerObservation["activity"]): ReturnType<WorkerReads["processes"]> {
    try {
      if (!receipt || signal.aborted) return pending;
      const { handle: saved, ancestor, trial, tree, runner, stream } = receipt.#proof;
      const { itemId, processId, script, bun } = trial;
      const [item] = actions;
      if (!sameWorker(saved, handle) || actions.length !== 1 || !item || item.id !== itemId
        || !trialCommand(item, saved, `${bun} ${script} ${saved.reservation.launchKey}`)
        || (stream ? !stream.confirms(item) : item.processId !== processId)) return pending;
      const interrupted = activity === "interrupted" && item.status === "failed"
        && (item.exitCode === null || (Number.isSafeInteger(item.exitCode) && item.exitCode !== 0));
      if (!interrupted && (item.status !== "completed" || item.exitCode !== 0)) return pending;
      const ids = tree.map(row => row.pid);
      const live = snapshot(runner, [ancestor.pid, ...ids]);
      if (!live || signal.aborted || !isDeepStrictEqual(live.get(ancestor.pid), ancestor)) return pending;
      for (const row of tree) {
        if (live.has(row.pid) && !isDeepStrictEqual(live.get(row.pid), row)) return pending;
      }
      // An omitted row in a successful multi-PID listing isn't proof of exit.
      if (live.size === 1) {
        const absent = runner.run(["ps", "-o", "pid=", "-p", ids.join(",")],
          { timeoutMs: 1000, env: { TZ: "UTC", LC_ALL: "C" } });
        if (signal.aborted || absent.code !== 1 || absent.stderr || absent.stdout) return pending;
      }
      return { ok: true, value: { handle, foreground: live.has(tree[0]!.pid) ? "present" : "clear",
        descendants: tree.slice(1).some(row => live.has(row.pid)) ? "present" : "clear" } };
    } catch { return pending; }
  }
}
