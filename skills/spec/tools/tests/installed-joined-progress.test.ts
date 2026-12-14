import { expect, test } from "bun:test";
import { join, relative } from "node:path";
import { progressRequest } from "./installed-joined-progress";

test("the SDK preload can inspect the active Claude process before the ordinary CLI dispatches", async () => {
  const entry = join(import.meta.dir, "installed-claude-file.ts");
  const { metafile } = await Bun.build({ entrypoints: [entry], target: "bun", metafile: true });
  if (!metafile) throw Error("Missing SDK fixture graph");
  const eager = new Set([relative(process.cwd(), entry)]);
  for (const path of eager) {
    const file = metafile.inputs[path];
    if (!file) throw Error("Missing import " + path);
    for (const edge of file.imports) if (!edge.external && edge.kind !== "dynamic-import") eager.add(edge.path);
  }
  for (const cli of ["spec.ts", "codex.ts"]) expect(eager.has(relative(process.cwd(), join(import.meta.dir, "..", cli)))).toBeFalse();
});

test("the SDK fixture accepts one bounded joined update without arguments that could supply identity or consent", () => {
  const request = "update alpha 1";
  const task = "1.2";
  const evidence = "src/codex.ts";
  expect(progressRequest(request, task, evidence)).toEqual({ spec: "alpha", phase: "1", request, task, evidence });
  for (const text of ["resume alpha 1", "update alpha", "update 1", "update alpha phase 1",
    "update alpha 1 --approved", "reply update alpha 1", "update ../alpha 1", request + "\n"]) {
    expect(progressRequest(text, task, evidence)).toBeUndefined();
  }
  for (const field of ["", "--approved", " ", "a\nb", "\u0000", "x".repeat(4097)]) {
    expect(progressRequest(request, task, field)).toBeUndefined();
    expect(progressRequest(request, field, evidence)).toBeUndefined();
  }
});
