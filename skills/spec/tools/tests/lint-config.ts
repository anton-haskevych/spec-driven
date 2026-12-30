import { readFileSync } from "node:fs";
import type { Tree } from "./tree";

export type Exceptions = { commands: string[]; waitFirst: string[]; counts: Record<string, { remote?: number; process?: number; kind: string; why: string }> };

// The project's own rules in a temporary project, with a list of exceptions that is its own.
export function lintConfig(tree: Tree, counts: Exceptions["counts"] = {}) {
  for (const path of ["bunfig.toml", "lint/one-way-out.ts", "skills/spec/tools/core/git-process.ts", "skills/spec/tools/core/local-verbs.ts"])
    tree.write(path, readFileSync(path, "utf8"));
  tree.write("lint/exceptions.json", JSON.stringify({ counts }));
}
