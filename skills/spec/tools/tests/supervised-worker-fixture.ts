import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { WorkerHandle } from "../crew/worker-ownership";
import { WorkerProcessReceipt } from "./support/runtime/codex/worker-processes";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import type { Tree } from "./tree";

function readMarker(file: string) {
  const row = parseJson(readFileSync(file, "utf8"));
  if (!isRecord(row) || typeof row.key !== "string" || typeof row.depth !== "number"
    || typeof row.pid !== "number" || typeof row.ppid !== "number" || typeof row.at !== "string") throw Error("bad marker");
  const { key, depth, pid, ppid, at } = row;
  return { key, depth, pid, ppid, at };
}

type CommandContext = Pick<WorkerHandle, "session" | "turn"> & { reservation: Pick<WorkerHandle["reservation"], "cwd"> };

export function execution(handle: CommandContext, command: string, processId: string | null) {
  const start = {
    type: "commandExecution", id: "exec-" + crypto.randomUUID(), source: "unifiedExecStartup",
    command: "/bin/zsh -c '" + command + "'", cwd: handle.reservation.cwd, processId,
    status: "inProgress", commandActions: [{ type: "unknown", command }], aggregatedOutput: null, exitCode: null, durationMs: null,
  };
  const frame = (method: string, item: Record<string, unknown>) =>
    ({ method, params: { threadId: handle.session.id, turnId: handle.turn, item } });
  return { start, frame };
}

type Trial = ReturnType<typeof workerPassFixture>;

export function assignedHistory(f: Trial) {
  const start = f.calls.find(call => call.method === "turn/start");
  const named = f.calls.find(call => call.method === "thread/name/set");
  if (!start || !named || named.threadId !== start.threadId) throw Error("missing recorded assignment");
  const user = { type: "userMessage", id: "original", content: structuredClone(start.input) };
  f.native.state.actions.push(user);
  const read = f.native.ports.request;
  f.native.ports.request = async (call, signal) => {
    const result = await read(call, signal);
    if (call.method !== "thread/read" || !result.ok || !isRecord(result.value) || !isRecord(result.value.thread)) return result;
    return { ok: true, value: { thread: { ...result.value.thread, name: named.name } } };
  };
  return user;
}

export async function supervisedWorker(tree: Tree, f: Trial, handle: WorkerHandle, duringInterrupt?: () => Promise<void>) {
  const script = realpathSync(tree.write("process-tree.ts", readFileSync(join(import.meta.dir, "supervised-bun-child.ts"), "utf8")));
  const monitor = WorkerProcessReceipt.supervise(handle, script);
  if (!monitor) throw Error("could not pin Bun supervisor");
  const argv = [process.execPath, script, handle.reservation.launchKey];
  const { start, frame } = execution(handle, argv.join(" "), null);
  // lstart only distinguishes whole seconds. Never rely on same-second ordering.
  await Bun.sleep(1050 - Date.now() % 1000);
  monitor.observe(frame("item/started", start));
  const child = Bun.spawn(argv, { cwd: handle.reservation.cwd, env: { HOME: tree.root },
    stdio: ["ignore", "ignore", "inherit"] });
  const end = { ...start, aggregatedOutput: "", durationMs: 40,
    processId: duringInterrupt ? "53098" : null, status: duringInterrupt ? "failed" : "completed",
    exitCode: duringInterrupt ? null : 0 };
  const complete = () => {
    monitor.observe(frame("item/completed", end));
    f.native.state.actions.unshift(structuredClone(end));
  };
  let receipt: WorkerProcessReceipt | undefined;
  try {
    const deadline = AbortSignal.timeout(2000);
    while (!existsSync(join(tree.root, "1"))) {
      deadline.throwIfAborted();
      if (child.exitCode !== null) throw Error("trial exited early");
      await Bun.sleep(10);
    }
    const markers = ["0", "1"].map(name => readMarker(join(tree.root, name)));
    receipt = monitor.capture(child, markers);
    if (!receipt) throw Error("missing live Bun process receipt");
    // The live command on the recorded root supplies a loaded thread and its original history.
    f.native.state.loaded = true;
    assignedHistory(f);
    if (duringInterrupt) {
      f.transport.processReceipt = receipt;
      const interrupt = f.transport.interrupt;
      f.transport.interrupt = async (...args) => {
        const ack = await interrupt(...args);
        complete();
        return ack;
      };
      await duringInterrupt();
    }
  } finally {
    tree.write("finish", "");
    expect(await child.exited).toBe(0);
  }
  if (!duringInterrupt) complete();
  return receipt;
}
