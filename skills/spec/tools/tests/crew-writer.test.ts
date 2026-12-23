import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { newRunFile } from "../crew/run-state";
import type { WorkerHandle } from "../crew/worker-ownership";
import { writerJobRefusal, type CrewWriter } from "../runtime/writer-state";
import { createTree } from "./tree";

test("only the recorded live execute worker may verify its writer during an active run", () => {
  const tree = createTree("crew-writer-");
  try {
    const source = { runtime: "codex", key: "local" } as const;
    const dir = realpathSync(tree.root);
    const handle: WorkerHandle = {
      session: { source, id: "worker" }, turn: "first",
      reservation: { repository: dir, run: "alpha", generation: "current", launchKey: "assigned",
        target: { kind: "execute", spec: "alpha", id: "1" }, source, slot: 1,
        machine: "host", user: "runner", cwd: "/work/alpha", revision: "sha256:" + "b".repeat(64) },
    };
    const writer: CrewWriter = { handle, runFile: "run-alpha.md", current: () => true };
    tree.write("crew/run-alpha.md", newRunFile({ overseer: "", spec: "alpha", runner: "runner", started: "now",
      caps: { workers: 1, babysitters: 1 } }));
    tree.write("crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
    expect(writerJobRefusal(dir, "verify")).toBeDefined();
    expect(writerJobRefusal(dir, "activate", writer)).toBeDefined();
    expect(writerJobRefusal(dir, "rollback", writer)).toBeDefined();
    expect(writerJobRefusal(dir, "verify", writer)).toBeUndefined();
    expect(writerJobRefusal(dir, "verify", { ...writer, current: () => false })).toBeDefined();
    expect(writerJobRefusal(dir, "verify", { ...writer, handle: { ...handle, turn: "other" } })).toBeDefined();
    tree.write("crew/unknown", "work");
    expect(writerJobRefusal(dir, "verify", writer)).toBeDefined();
  } finally { tree.cleanup(); }
});
