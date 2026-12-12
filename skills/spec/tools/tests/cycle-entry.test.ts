import { expect, test } from "bun:test";
import { join } from "node:path";
import { runCycleEntry } from "../runtime/codex/cycle-entry";

const root = join(import.meta.dir, "../../../..");
const entry = { cwd: root, runtime: "codex", codexRoot: root, claudeRoot: root, revision: "wrong" } as const;

test("the managed board entry rejects an unpinned generation before native discovery", async () => {
  expect(await runCycleEntry({ ...entry, operation: { action: "sync", generation: "" } }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("generation") });
});

test("session removal must run from a verified package pair", async () => {
  expect(await runCycleEntry({ ...entry, operation: { action: "end", generation: crypto.randomUUID() } }))
    .toMatchObject({ ok: false, reason: expect.stringContaining("installed paths") });
});
