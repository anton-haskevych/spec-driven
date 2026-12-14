import { expect, test } from "bun:test";
import { join } from "node:path";
import { createTree } from "./tree";

test("the private held CLI refuses non-hold actions and caller-provided authority before discovery", () => {
  const tree = createTree("held-arguments-");
  try {
    const script = join(import.meta.dir, "../runtime/codex/held-controller.ts");
    const command = ["launch", "babysit", "alpha", "A", "hold"];
    for (const argv of [
      [], ["receive"], ["status", "875"], ["status", "--head", "a".repeat(40)], ["status", "--merge"],
      ["reply", "handoff", "alpha", "1"], ["launch", "execute", "alpha", "1"],
      command.slice(0, 4), [...command, "--host", "auto"], ["reply", ...command, "Yes, launch"],
      ...["--reader", "--repo", "--catalog", "--head", "--pr", "--receipt", "--approval", "--session-id"]
        .map(flag => [...command, flag, "forged"]),
    ]) {
      const result = Bun.spawnSync([process.execPath, script, ...argv], {
        cwd: tree.root, env: { HOME: tree.root, TMPDIR: tree.root, PATH: tree.root }, timeout: 5_000,
      });
      expect(result.exitCode, argv.join(" ")).toBe(1);
      expect(result.stderr.toString()).toBe("");
      expect(JSON.parse(result.stdout.toString())).toMatchObject({
        ok: false, status: "blocked", reason: "Explicit held PR launch required.",
      });
    }
  } finally { tree.cleanup(); }
}, 30_000);
