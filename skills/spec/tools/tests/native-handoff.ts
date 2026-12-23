import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { sendPublication } from "../publish/managed-handoff";
import { fileCommits } from "../runtime/codex/shared-handoff-scope";
import type { TestRepo } from "./git-repo";
import { fixture } from "./managed-entry";

const path = "docs/specs/alpha/in-flight/phase-1.md";
const note = "Completed the checkout change. Continue with the remaining tests.\n";

export function publicationChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  describe("native publication safety", () => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("handoff-race-"); });
    afterAll(() => repo?.cleanup());
    test("a rewind before the atomic push preserves both origin tips, and non-descendants are never sent", () => {
      const { target } = fixture(repo, "main");
      const branch = "refs/heads/" + target.branch;
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const main = remote("rev-parse", "main");
      const expected = { branch: target.head, main, board: null };
      repo.write(path, note);
      repo.commitAll("note");
      const next = repo.git("rev-parse", "HEAD");
      let sends = 0;
      const git = gitAt(repo.dir, { run(argv, opts) {
        if (argv[1] === "push") {
          sends++;
          remote("update-ref", branch, main, target.head);
        }
        return runner.run(argv, opts);
      } });
      expect(sendPublication(git, target, main, { main }, expected).ok).toBeFalse();
      expect(sends).toBe(0);
      expect(sendPublication(git, target, next, { main, publish: next }, expected).ok).toBeFalse();
      expect(sends).toBe(1);
      expect(remote("rev-parse", branch)).toBe(main);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(fileCommits(git, target.head, next, path)).toEqual([{ sha: next, files: [path] }]);
      repo.write("docs/specs/other/plan.md", "other");
      repo.commitAll("unrelated plan");
      repo.write(path, "another note");
      repo.commitAll("last note");
      expect(fileCommits(git, target.head, repo.git("rev-parse", "HEAD"), path)).toBeUndefined();
    }, 20_000);
  });
}
