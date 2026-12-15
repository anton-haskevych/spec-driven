import type { RunResult } from "../core/run";
import type { WorkerHandle } from "../crew/worker-ownership";
import { WorkerProcessReceipt } from "./support/runtime/codex/worker-processes";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import observed from "./fixtures/codex-lifecycle/observed.json";
import { strictRunner } from "./stub-runner";

export function processTree(key: string, mode: "foreground" | "yielded", bun: string, script: string) {
  const markers = observed[mode].markers.map(row => ({ ...row, key }));
  const terminal = observed.yielded.initialTerminals.data[0]!;
  const ancestor = { pid: markers[0]!.ppid, ppid: 1, start: "Mon Nov  9 03:38:22 2026", command: "/trial/supervisor" };
  const trial = { markers, bun, script,
    itemId: mode === "yielded" ? terminal.itemId : "foreground-exec", processId: mode === "yielded" ? terminal.processId : null };
  const command = `${bun} ${script} ${key}`;
  const start = mode === "yielded" ? "Mon Nov  9 03:41:51 2026" : "Mon Nov  9 03:40:49 2026";
  const parent = `${ancestor.pid} ${ancestor.ppid} ${ancestor.start} ${ancestor.command}\n`;
  const rows = markers.map(m => `${m.pid} ${m.ppid} ${start} ${command}${m.depth ? " " + m.depth : ""}\n`);
  const listing: RunResult = { code: 0, stdout: parent + rows.join(""), stderr: "" };
  const absent: RunResult = { code: 1, stdout: "", stderr: "" };
  const ids = markers.map(m => m.pid).join(",");
  const runner = strictRunner([
    [["ps", "-ww", "-o", "pid=,ppid=,lstart=,command=", "-p", String(ancestor.pid)], { stdout: parent }],
    [["ps", "-ww", "-o", "pid=,ppid=,lstart=,command=", "-p", ancestor.pid + "," + ids], listing],
    [["ps", "-o", "pid=", "-p", ids], absent],
  ]);
  return { ancestor, trial, command, parent, rows, listing, absent, runner };
}

export function processFixture(handle: WorkerHandle, mode: "foreground" | "yielded" = "foreground") {
  const tree = processTree(handle.reservation.launchKey, mode, "/trial/bun", "/trial/process-tree.ts");
  const { ancestor, trial, runner, command } = tree;
  const item = { type: "commandExecution", id: trial.itemId, processId: trial.processId, cwd: handle.reservation.cwd,
    command, status: "completed", exitCode: 0 };
  const capture = () => WorkerProcessReceipt.pin(handle, ancestor, runner)?.(trial);
  return { ...tree, capture, item };
}

export function bindProcessFixture(f: ReturnType<typeof workerPassFixture>, handle: WorkerHandle, mode?: "foreground" | "yielded") {
  const sample = processFixture(handle, mode);
  const receipt = sample.capture();
  if (!receipt) throw Error("expected live trial lineage");
  f.transport.processReceipt = receipt;
  f.native.state.actions.push(sample.item);
  sample.listing.stdout = sample.parent;
  return sample;
}
