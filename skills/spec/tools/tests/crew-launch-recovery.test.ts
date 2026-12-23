import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { verifyReadmission } from "./crew-preparation";
import { releasesUnsentLaunches } from "./crew-unsent";
import { createTree } from "./tree";

test("a launcher that died frees only its unsent slots, never a live, claimed or changed launch", async () => {
  const tree = createTree("crew-launch-recovery-");
  try {
    const root = realpathSync(tree.root);
    const launcher = Bun.spawnSync([process.execPath, join(import.meta.dir, "crew-launch-recovery-process.ts"), root]);
    expect(launcher.stderr.toString()).toBe("");
    expect(launcher.exitCode).toBe(0);
    await verifyReadmission(root);
    await releasesUnsentLaunches(join(root, "unsent"));
  } finally { tree.cleanup(); }
});
