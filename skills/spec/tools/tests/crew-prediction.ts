import { selectWorker } from "./crew-joined-socket";
import { expect } from "bun:test";
import { watch, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { planMemoryForSession } from "../plan/plan-version";
import { LOCAL_CODEX } from "../runtime/sessions";

export async function checkPrediction(cwd: string, home: string, git: (...args: string[]) => string,
  frames: string[], invoke: (dir: string, id: string, request: string, args: string[]) => Promise<string>, parallel: boolean) {
  const memory = planMemoryForSession({ source: LOCAL_CODEX, id: "controller" }, home);
  memory.show("alpha", { version: 0, phases: [] });
  const dir = join(cwd, ".git/spec-board");
  function files(path: string): string[] {
    if (!existsSync(path)) return [];
    return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
      const file = join(path, entry.name);
      return entry.isDirectory() ? files(file) : [file, readFileSync(file, "utf8")];
    });
  }
  const snapshot = () => [
    git("status", "--porcelain"), git("branch", "--list"), git("ls-remote", "origin"),
    ...files(join(dir, "crew")), ...files(join(dir, "claims")), ...files(join(home, ".spec-driven")),
    memory.shown("alpha"), [...frames],
  ];
  // This run has no delegated work yet. Let the startup process drain
  // before checking that preview leaves even machine state untouched.
  const machine = join(home, ".spec-driven", "crew");
  const running = () => existsSync(join(machine, "coordinator.json")) || existsSync(join(machine, "c.sock"));
  // Polled, because a busy Mac can lose the last file event and the test would wait for it forever.
  while (running()) await Bun.sleep(20);
  const before = snapshot();
  const command = (...args: string[]) => invoke(cwd, "controller", "oversee-crew alpha", args);
  const answer = await command("ready", "alpha", "--order");
  expect(snapshot()).toEqual(before);
  expect(answer).toContain("Crew picks " + (parallel ? "1, 2" : "1") + " ·");
  if (parallel) expect(answer).toContain("read before they start · 3: 3.2 Verify on production");
  else expect(answer).not.toContain("read before");
}

export async function parallelTick(cwd: string, home: string, socket: ReturnType<typeof import("./crew-joined-socket").joinedSocket>,
  controller: (action: string) => Promise<string>) {
  socket.previous.set("second", { ...socket.state, workerId: "second", turn: "parallel-turn" });
  socket.hooks.native = (method, params) => {
    if (method === "initialize") return { codexHome: join(home, ".codex") };
    if (method !== "thread/start") return;
    const id = String(params.cwd).endsWith("-pr-b") ? "second" : "worker";
    if (socket.state.workerId !== id) selectWorker(socket, id);
  };
  const dir = join(cwd, ".git/spec-board/crew");
  const run = () => readFileSync(join(dir, "run-alpha.md"), "utf8");
  const fast = Promise.withResolvers<void>();
  const watcher = watch(dir, () => {
    if (run().includes("codex-second")) fast.resolve();
  });
  let delayed = false;
  socket.hooks.beforeReply = (method, params) => {
    if (method !== "thread/start" || !String(params.cwd).endsWith("-pr-a")) return;
    delayed = true;
    return fast.promise;
  };
  try {
    const report = await controller("tick");
    expect(delayed, report).toBeTrue();
    expect(run(), report).toContain("codex-second");
    return report;
  } finally {
    delete socket.hooks.beforeReply;
    fast.resolve();
    watcher.close();
  }
}
