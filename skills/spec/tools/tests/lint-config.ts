import { readFileSync } from "node:fs";
import { createTree, type Tree } from "./tree";

export type Exceptions = { commands: string[]; waitFirst: string[]; counts: Record<string, { remote?: number; process?: number; kind: string; why: string }> };

// Who may do what the rules refuse, as in lint/*.json.
export interface Allowed {
  counts?: Exceptions["counts"];
  merged?: Record<string, string>;
  retried?: Record<string, { plans: number; why: string }>;
}

// The project's own rules in a temporary project, with lists of exceptions that are its own.
export function lintConfig(tree: Tree, { counts = {}, merged = {}, retried = {} }: Allowed = {}) {
  for (const path of ["bunfig.toml", "lint/plugin.ts", "lint/one-way-out.ts", "lint/merge-questions.ts", "lint/retried-plans.ts", "lint/syntax.ts", "skills/spec/tools/core/git-process.ts", "skills/spec/tools/core/local-verbs.ts"])
    tree.write(path, readFileSync(path, "utf8"));
  tree.write("lint/exceptions.json", JSON.stringify({ counts }));
  tree.write("lint/merge-questions.json", JSON.stringify(merged));
  tree.write("lint/retried-plans.json", JSON.stringify(retried));
}

export function lintTools(files: Record<string, string>, allowed?: Allowed) {
  const tree = createTree();
  try {
    lintConfig(tree, allowed);
    for (const [name, source] of Object.entries(files)) tree.write("skills/spec/tools/" + name, source);
    const result = Bun.spawnSync([process.execPath, "lint", "--format=unix", "--quiet"], { cwd: tree.root });
    return { status: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
  } finally { tree.cleanup(); }
}
