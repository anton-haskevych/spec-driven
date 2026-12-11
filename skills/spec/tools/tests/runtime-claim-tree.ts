import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { gitStub } from "./stub-runner";
import { createTree } from "./tree";

export function claimTree() {
  const tree = createTree("runtime-claim-");
  const dir = tree.root;
  const linked = { dir: join(dir, "worker") };
  mkdirSync(linked.dir);
  const stdout = `worktree ${dir}\nbranch refs/heads/main\n\nworktree ${linked.dir}\nbranch refs/heads/feat/worker\n`;
  const runner = gitStub({ commonDir: join(dir, ".git"), answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout }],
  ] });
  return { dir, linked, runner, cleanup: tree.cleanup };
}
