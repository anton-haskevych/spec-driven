import { expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { exportPointers, exportSource, exportText } from "../plan/export-source";
import { phaseDoc, specDoc } from "./record-factories";
import { createTree } from "./tree";

test("export sources require unique safe pointers and never follow linked files", () => {
  const tree = createTree();
  try {
    const dir = realpathSync(tree.root);
    const plan = { spec: specDoc(), phases: [phaseDoc()] };
    const pointer = "phases/phase-1.md";
    tree.write("progress.md", "local");
    const destination = tree.write("phases/other.md", "private");
    const linked = join(dir, pointer);
    symlinkSync(destination, linked);
    expect(exportText(linked)).toBeUndefined();
    expect(exportSource(dir, plan)).toEqual({ progress: "local", phases: [] });
    expect(exportPointers({ ...plan, phases: [phaseDoc(), phaseDoc()] })).toBeUndefined();
    expect(exportSource(dir, { ...plan, phases: [phaseDoc({ file: "../file.md" })] })).toBeUndefined();
  } finally { tree.cleanup(); }
});
