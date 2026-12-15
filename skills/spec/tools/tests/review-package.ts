import { afterAll, beforeAll } from "bun:test";
import { copyFileSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { requiredCandidateFiles } from "../runtime/codex/candidate";
import { createTree, type Tree } from "./tree";

const source = realpathSync(join(import.meta.dir, "../../../.."));

export async function copyTestPackage(root: string, entries: string[]) {
  const files = requiredCandidateFiles();
  const entrypoints = entries.map(name => join(source, "skills/spec/tools/runtime", name));
  const graph = await Bun.build({ entrypoints, target: "bun", metafile: true });
  if (!graph.metafile) throw Error("Missing fixture import graph");
  for (const input of Object.keys(graph.metafile.inputs)) {
    const file = relative(source, input);
    if (!file.startsWith("skills/")) throw Error("Unexpected fixture dependency " + file);
    files.add(file);
  }
  for (const file of files) {
    const target = join(root, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(source, file), target);
  }
}

export function reviewProjects() {
  let installation: Tree;
  beforeAll(async () => {
    installation = createTree("review-installation-");
    await copyTestPackage(installation.root, ["codex/managed-review-assignment.ts", "codex/review-assignment.ts"]);
  });
  afterAll(() => installation?.cleanup());
  return () => ({ ...createTree("review-"), reviewRoot: realpathSync(installation.root) });
}
