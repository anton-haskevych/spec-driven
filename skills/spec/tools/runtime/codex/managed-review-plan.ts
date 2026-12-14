import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { committedDocuments } from "../../commands/managed-pickup";
import type { Git } from "../../core/git";
import { NETWORK } from "../../core/remote-push";
import { resolveSpec } from "../../core/spec-folders";
import { baseProject } from "../../mainline/load";
import type { PlanSource } from "../../plan/read-plans";
import { loadSettings, SETTINGS_FILE } from "../../playbook/settings";
import type { ReviewPublication } from "./managed-review";

// managedStatus verifies the published plan and record. It deliberately
// permits local divergence for display. A reviewer will read the checkout.
export async function publishedReviewPlan(git: Git, scope: ReviewPublication, plans: PlanSource) {
  const { cwd, head, main, branch, defaultBranch, spec } = scope;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string" || folder.dir !== join(cwd, "docs/specs", spec)) return false;
  const state = plans.state(folder);
  if (!state.hasProgress || !state.phases.length || state.phases.some(row => !row.entry?.trim())) return false;
  const dir = "docs/specs/" + spec;
  const base = await baseProject(git, main);
  if (!base.ok || base.value.commonDir !== scope.common) return false;
  const docs = loadSettings(base.value.dir).docs;
  if (branch === defaultBranch) {
    if (head !== main) return false;
  } else {
    const ref = "refs/heads/" + branch;
    const tip = git.run(["ls-remote", "--refs", "origin", ref], NETWORK);
    if (tip.code || tip.stderr || tip.stdout !== head + "\t" + ref + "\n") return false;
    const paths = docs === "main" ? [SETTINGS_FILE, dir] : [SETTINGS_FILE];
    if (!git.out(["--no-replace-objects", "diff", "--quiet", main, head, "--", ...paths]).ok) return false;
  }
  const source = docs === "main" || head === main ? base : await baseProject(git, head);
  if (!source.ok) return false;
  const published = resolveSpec(source.value.dir, spec);
  if (typeof published === "string" || published.dir !== join(source.value.dir, dir)
    || !isDeepStrictEqual(state.phases, plans.state(published).phases)) return false;
  const paths = ["CLAUDE.md", "progress.md", ...state.phases.map(row => row.pointer)].map(path => dir + "/" + path);
  return !!committedDocuments(git, cwd, head, paths);
}
