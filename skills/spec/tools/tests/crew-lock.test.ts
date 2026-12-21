import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { acquireClaimLock, changeIfUnchanged } from "../claims/atomic-file";
import { createTree } from "./tree";

test("a crashed crew writer releases only its own acquisition, never a replacement or a resume charge", () => {
  const tree = createTree();
  try {
    const capacity = join(tree.root, "crew-capacity");
    const file = tree.write("crew/run-alpha.md", "before");
    const lock = capacity + ".lock";
    const acquire = () => acquireClaimLock(capacity);
    const crash = () => {
      const path = join(import.meta.dir, "../claims/atomic-file.ts");
      const child = Bun.spawnSync([process.execPath, "-e", `
        import { acquireClaimLock } from ${JSON.stringify(path)};
        if (!acquireClaimLock(${JSON.stringify(capacity)})) process.exit(1);
        if (!acquireClaimLock(${JSON.stringify(file)})) process.exit(2);
        process.exit(42);
      `]);
      expect(child.exitCode).toBe(42);
    };
    crash();
    expect(changeIfUnchanged(file, "before", "after")).toBeTrue();
    const holder = acquire();
    expect(holder?.current()).toBeTrue();
    expect(acquire()).toBeUndefined();
    holder?.release();
    crash();
    const text = readFileSync(lock, "utf8");
    renameSync(lock, lock + ".old");
    writeFileSync(lock, text);
    expect(acquire()).toBeUndefined();
    expect(readFileSync(lock, "utf8")).toBe(text);
    writeFileSync(lock, "resume-existing");
    expect(acquire()).toBeUndefined();
    expect(readFileSync(lock, "utf8")).toBe("resume-existing");
  } finally { tree.cleanup(); }
});
