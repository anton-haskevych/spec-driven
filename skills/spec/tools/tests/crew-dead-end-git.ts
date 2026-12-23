import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { controllerToken } from "../crew/run-state";
import { rotateWorker, type joinedSocket } from "./crew-joined-socket";

// Phase 3 holds a check of its own release, and phase 4 waits for phase 3. Nothing but the wording says so.
export const DEAD_END = [
  { id: "3", edges: "needs: []\npr: C", tasks: ["Build the reader and test it with Playwright", "Verify on production after the PR merges"] },
  { id: "4", edges: "needs: [3]\npr: D", tasks: ["Switch the page to the reader"] },
];

interface Crew {
  cwd: string;
  home: string;
  socket: ReturnType<typeof joinedSocket>;
  oversee(...args: string[]): Promise<string>;
  published(phase: string): string;
}

// The running crew corrects its own plan: same run, same workers, then the reader starts and its check waits.
export async function repairsRunningPlan({ cwd, home, socket, oversee, published }: Crew) {
  const run = () => readFileSync(join(cwd, ".git/spec-board/crew/run-alpha.md"), "utf8");
  const token = controllerToken(run());
  // The coordinator wakes on the correction too. While its pass runs, a tick answers "recheck".
  const tick = async (...args: string[]) => {
    for (;;) {
      const text = await oversee("crew", "tick", "alpha", ...args, "--controller", token);
      if (!text.startsWith("Crew already scheduling")) return text;
    }
  };
  const file = join(home, "revision.json");
  const revise = (...args: string[]) => oversee("crew", "direct", "--spec", "alpha", token, "plan", "revise", "alpha", "--file", file, ...args);
  expect(await tick()).toContain("Read before it starts: alpha 3: 3.2 Verify on production after the PR merges.");
  const { planVersion } = JSON.parse(await oversee("crew", "direct", "--spec", "alpha", token, "plan", "show", "alpha", "--json"));
  writeFileSync(file, JSON.stringify({ planVersion, changes: [
    { addPhase: { title: "Verify the live reader", after: "3", tasks: [], edges: { code: false, needs: ["3"], needsMerged: ["3"] } } },
    { moveTasks: { fromPhase: "3", toPhase: "3a", tasks: ["3.2"] } },
    { setPhase: { phase: "4", fields: { needs: ["3a"] } } },
  ] }));
  expect(await oversee("sync-main")).toContain("Synced");
  const preview = await revise();
  expect(preview).toStartWith("{");
  writeFileSync(file, preview);
  expect(await revise("--apply")).toContain("confirmed");
  expect(published("3a")).toContain("Verify on production after the PR merges");
  const loaded = socket.hooks.native!;
  socket.hooks.native = (method, params) => {
    if (method === "thread/start") rotateWorker(socket, "third");
    if (method === "thread/loaded/list" && socket.state.workerId === "third" && socket.state.worker)
      return { data: ["controller", "worker", "second", "third"], nextCursor: null };
    return loaded(method, params);
  };
  const changed = await tick();
  expect(changed).toContain("Read before it starts: alpha 3");
  expect(socket.frames).toHaveLength(2);
  const started = await tick("--inspected", /--inspected (\w+)/.exec(changed)![1]!);
  expect(started).toContain("alpha execute 3");
  expect(started).not.toContain("Release check");
  expect(socket.frames).toHaveLength(3);
  expect(controllerToken(run())).toBe(token);
  expect(run()).toContain("codex-worker · alpha execute 1");
  expect(run()).not.toMatch(/alpha execute (3a|4)/);
}
