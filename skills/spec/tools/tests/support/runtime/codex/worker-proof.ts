import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import { parseJson } from "../../../../core/json";
import type { Runner } from "../../../../core/run";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { checkoutPath } from "../../../../launch/request";
import { GENERATION } from "../../../../runtime/writer-contract";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { WorkerProcessReceipt } from "./worker-processes";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

export interface WorkerProof {
  writerGeneration: string;
  supervisor: Parameters<typeof WorkerProcessReceipt.prepare>[0];
}

// Exact copy of tests/fixtures/codex-lifecycle/short-process-tree.ts in the
// disposable local origin. The observer never runs a command from a frame.
const fixture = "0169cd5bb538b682542a1fe6184e455c434b003378f1eb7b5cffa58e9e04abd5";

function marker(file: string) {
  const row = parseJson(readEntry(file) ?? "");
  if (!isRecord(row)) throw Error("missing process marker");
  const { key, pid, ppid, depth, at } = row;
  if (typeof key !== "string" || typeof pid !== "number" || typeof ppid !== "number"
    || typeof depth !== "number" || typeof at !== "string"
    || !isDeepStrictEqual(row, { key, pid, ppid, depth, at })) throw Error("invalid process marker");
  return { key, pid, ppid, depth, at };
}

type Frame = Record<string, unknown>;

export function prepareWorkerProof(origin: string, { supervisor, writerGeneration }: WorkerProof, runner: Runner) {
  if (!checkoutPath(origin) || !GENERATION.test(writerGeneration)) return;
  const root = realpathSync.native(origin);
  const grant = join(root, "spec-driven-worker-trial");
  const script = join(root, "process-tree.ts");
  const bun = process.execPath;
  if (![script, bun].every(path => checkoutPath(path) && /^[\w./-]+$/.test(path))
    || readEntry(grant) !== writerGeneration || Bun.CryptoHasher.hash("sha256", readEntry(script) ?? "", "hex") !== fixture) return;
  const identity = () => [realpathSync.native(origin), writerInstance(grant), writerInstance(script)];
  const original = identity();
  const files = [0, 1, 2].map(i => join(root, "pid-" + i + ".json"));
  const fresh = () => files.every(file => !lstatSync(file, { throwIfNoEntry: false }));
  if (!fresh()) return;
  const watch = WorkerProcessReceipt.prepare(supervisor, runner, { script, bun });
  if (!watch) return;

  let thread: string | undefined;
  let monitor: ReturnType<typeof watch>;
  let lost = false;
  const early: Frame[] = [];
  const current = () => !lost && isDeepStrictEqual(identity(), original) && readEntry(grant) === writerGeneration;
  return {
    current,
    disconnected() { lost = true; },
    arm(threadId: string) {
      if (thread || !current() || !fresh()) return false;
      thread = threadId;
      return true;
    },
    observe(frame: Frame) {
      if (lost || !thread) return;
      const { method, params } = frame;
      if (isRecord(params) && typeof params.threadId === "string" && params.threadId !== thread) return;
      if ("id" in frame) { lost = true; return; }
      if (method !== "item/started" && method !== "item/completed") return;
      // Notifications can precede the turn/start response. Never sample any
      // supplied PID until the confirmed pass returns the persisted owner.
      if (monitor) monitor.observe(frame);
      else if (early.length < 16) early.push(structuredClone(frame));
      else lost = true;
    },
    async collect(handle: WorkerHandle) {
      if (monitor || !current() || thread !== handle.session.id || handle.reservation.target.kind !== "execute") return;
      monitor = watch(handle);
      if (!monitor) return;
      for (const frame of early) monitor.observe(frame);
      early.length = 0;
      const deadline = AbortSignal.timeout(30_000);
      let receipt: WorkerProcessReceipt | undefined;
      while (current() && !deadline.aborted) {
        const state = monitor.state();
        if (state === "invalid") return;
        if (state === "completed") return receipt;
        if (!receipt && state === "running" && files.every(file => lstatSync(file, { throwIfNoEntry: false })?.isFile())) {
          receipt = monitor.capture(files.map(marker));
          if (!receipt) return;
        }
        await Bun.sleep(25);
      }
    },
    complete: () => current() && monitor?.state() === "completed",
  };
}
