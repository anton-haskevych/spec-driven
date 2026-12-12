import { expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import type { ManagedEntryRequest, ManagedEntryResult } from "../runtime/codex/managed-entry";
import { runManagedEdit } from "../runtime/codex/managed-edit";
import { fileHandoffNote } from "../runtime/managed-edit";
import { createTree } from "./tree";
import { claimDocument } from "./runtime-claim-factories";

const target = { spec: "alpha", phase: "1", docs: "main", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const request: ManagedEntryRequest = {
  runtime: "codex", cwd: "/repo", claudeRoot: "/a", codexRoot: "/b", revision: "wrong",
  operation: { shared: true, generation: crypto.randomUUID(), target, action: "execute" },
};

test("orientation, partial claims and interrupted registration never authorize an edit", async () => {
  const attempts: ManagedEntryResult[] = [
    { ok: false, reason: "registration uncertain", partialClaim: { local: claimDocument() } },
    { ok: true, value: { kind: "orientation", title: "Phase", pack: "Stop at orientation.", note: "next", syncRequired: "sync" } },
  ];
  for (const attempt of attempts) {
    let writes = 0;
    const result = await runManagedEdit(request, attempt, () => {
      writes++;
      return { ok: true, value: true };
    });
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("successful");
    expect(writes).toBe(0);
  }
});

test("file notes preserve newer text and leave joined progress to the board writer", () => {
  const tree = createTree();
  try {
    const folder = tree.spec("alpha", {});
    folder.dir = realpathSync(folder.dir);
    const file = join(folder.dir, "in-flight/phase-1.md");
    const context = { folder, phase: "1", joined: false };
    const effect = fileHandoffNote("New note");
    expect(effect({ ...context, joined: true }).ok).toBeFalse();
    expect(existsSync(file)).toBeFalse();
    expect(fileHandoffNote("  ")(context).ok).toBeFalse();
    expect(effect(context).ok).toBeTrue();
    expect(fileHandoffNote("stale")(context).ok).toBeFalse();
    expect(fileHandoffNote("stale")({ ...context, previous: "wrong" }).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe("New note");
  } finally { tree.cleanup(); }
});

test("a symlink cannot redirect the phase note", () => {
  const tree = createTree();
  try {
    const folder = tree.spec("alpha", {});
    folder.dir = realpathSync(folder.dir);
    symlinkSync(tree.root, join(folder.dir, "in-flight"));
    expect(fileHandoffNote("next")({ folder, phase: "1", joined: false }).ok).toBeFalse();
    expect(existsSync(join(tree.root, "phase-1.md"))).toBeFalse();
  } finally { tree.cleanup(); }
});
