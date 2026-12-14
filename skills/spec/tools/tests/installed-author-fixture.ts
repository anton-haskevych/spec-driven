import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fullCommit } from "../core/commit";
import { gitAt, gitCommonDir } from "../core/git";
import { systemRunner } from "../core/run";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { brief, dir, quote, research, slug, stub } from "./planning-fixture";

const marker = ".spec-driven-author-preview";
const markerText = (original: string, pilot: string) => `spec-driven cart preview v1\n${original}\n${pilot}\n`;

// Seed once, outside the native author. No decisions, pickup receipts or plan.
export function seedAuthorPreview(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  pilot.write("src/cart.ts", "export const total = (cents: number, fixed: boolean, percent: boolean) => cents - (fixed ? 1000 : percent ? cents / 5 : 0);\n");
  pilot.write("docs/specs/shipping/CLAUDE.md", "---\nstatus: active\n---\n# Shipping\n");
  pilot.write("docs/specs/shipping/progress.md", "- [ ] Phase 1 — Shipping → `phases/phase-1.md`\n");
  pilot.write("docs/specs/shipping/code-map.md", "| `src/cart.ts` | Estimate shipping |\n");
  pilot.write(ideaPaths(slug).closed, `---\ntitle: Cart totals\nresolution: promoted → ${dir}/\n---\n${quote}\n`);
  stub(pilot);
  pilot.write(dir + "/product-brief.md", brief + "\n## Original idea\n\n" + quote + "\n");
  research(pilot);
  pilot.commitAll("Seed promoted cart idea, brief and two research lenses");
  const flag = join(repo.root, marker);
  writeFileSync(flag, markerText(repo.git("rev-parse", "HEAD"), pilot.git("rev-parse", "HEAD")), { flag: "wx" });
  return flag;
}

export function authorInput(root: string, mode: "idea" | "prep") {
  // The installed planning selector requires the text before the skill.
  return [
    { type: "text", text: mode === "idea" ? "idea " + quote : "prep " + slug },
    { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") },
  ] as const;
}

export function isolatedGit() {
  const env = process.env;
  if (env.GIT_CONFIG_COUNT || env.GIT_CONFIG_PARAMETERS || env.GIT_DIR || env.GIT_COMMON_DIR || env.GIT_WORK_TREE
    || env.GIT_INDEX_FILE || env.GIT_OBJECT_DIRECTORY || env.GIT_ALTERNATE_OBJECT_DIRECTORIES) throw Error("Remove Git overrides.");
  Object.assign(env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
    GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_OPTIONAL_LOCKS: "0" });
}

export function markedAuthor(root: string) {
  const flag = join(root, marker);
  const stat = lstatSync(flag);
  const cwd = join(root, "pilot");
  const original = join(root, "work");
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(flag) !== flag || realpathSync(process.cwd()) !== cwd) return;
  function check(path: string) {
    const git = gitAt(path, systemRunner);
    const common = gitCommonDir(git);
    if (!common.ok || common.value !== join(path, ".git") || realpathSync(common.value) !== common.value
      || !lstatSync(common.value).isDirectory()) return;
    const head = git.out(["rev-parse", "--verify", "HEAD"]);
    const remote = git.run(["remote"]);
    const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored"]);
    if (head.ok && fullCommit(head.value) && verifiedIndexForRemoval(git)
      && [remote, status].every(r => !r.code && !r.stdout && !r.stderr)) return head.value;
  }
  const base = check(original);
  const head = check(cwd);
  if (!base || !head || readFileSync(flag, "utf8") !== markerText(base, head)) return;
  const parent = gitAt(cwd, systemRunner).out(["rev-parse", "HEAD^"]);
  if (parent.ok && parent.value === base) return { cwd, original, head };
}
