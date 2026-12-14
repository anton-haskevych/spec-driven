import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { pairedRegistry, registryGit } from "./crew-capacity-fixture";
import { lease, registryFixture } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import { runText } from "./crew-worker-lifecycle-fixture";
import type { TestRepo } from "./git-repo";

export function crewRegistryChecks(create: (prefix: string) => TestRepo, gitRunner: Runner) {
  describe("private crew registry", () => {
    let repo: TestRepo;
    let linked: string;
    const run = ".git/spec-board/crew/run-alpha.md";
    beforeAll(() => {
      repo = create("crew-registry-");
      linked = realpathSync.native(repo.addWorktree("linked", "feat/alpha-pr-a").dir);
      repo.write(run, runText.replace("anton", "spec-tests"));
    });
    afterAll(() => repo?.cleanup());

    test("only a current published main-checkout registration can supply the run", async () => {
      const cwd = realpathSync.native(repo.dir);
      const f = registryFixture(cwd, join(cwd, ".git"), "spec-tests");
      const port = gitRecordPort(gitAt(cwd, gitRunner))!;
      const initial = { kind: "absent" } as const;
      const sha = unwrap(port.commit(initial, [...f.texts()].map(([path, text]) => ({ path, text })), "Register controller"));
      expect(port.push(sha, initial).kind).toBe("pushed");
      const calls: string[][] = [];
      const runner: Runner = { run(argv, options) {
        calls.push([...argv]);
        return gitRunner.run(argv, options);
      } };
      const attempts: string[] = [];
      const open = (cwd: string) => pairedRegistry(f, "alpha", { cwd, current: async () => true }, registryGit(runner, attempts, {}));
      const read = open(cwd);
      const before = [repo.git("ls-remote", "origin"), repo.git("show-ref"), readFileSync(join(cwd, run), "utf8")];
      const first = unwrap(await read("one", lease));
      expect(unwrap(await read("two", lease)).controllers).toEqual(first.controllers);
      const beforeLinked = calls.length;
      f.row.cwd = linked;
      expect((await open(linked)("linked", lease)).ok).toBeFalse();
      expect(calls.length).toBeGreaterThan(beforeLinked);
      f.row.cwd = cwd;
      expect([repo.git("ls-remote", "origin"), repo.git("show-ref"), readFileSync(join(cwd, run), "utf8")]).toEqual(before);
      expect(calls.some(args => args.includes("fetch") || args.includes("push") || args.includes("update-ref"))).toBeFalse();
      repo.git("push", "-q", "origin", ":" + RECORD_REF);
      expect(repo.git("rev-parse", RECORD_TRACKING_REF)).toBe(sha);
      const beforeStale = calls.length;
      expect((await read("stale", lease)).ok).toBeFalse();
      expect(calls.slice(beforeStale).some(args => args.includes("ls-remote"))).toBeTrue();
      expect(attempts).toEqual([]);
    }, 15_000);
  });
}
