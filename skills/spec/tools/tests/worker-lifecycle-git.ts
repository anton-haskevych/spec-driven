import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { managedCheck } from "./support/crew/managed-tick";
import { managedWait } from "./support/crew/managed-wait";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { heldCrew } from "./crew-held-pr-fixture";
import { unwrap } from "./crew-tick-fixture";
import { fakeClock } from "./fake-clock";
import type { TestRepo } from "./git-repo";
import { createTree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";

export function workerLifecycleChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  test("private held PR rechecks ownership and assigned checkout after a scheduled wait and restart", async () => {
    const repo = create("crew-resume-");
    const tree = createTree("crew-resume-machine-");
    try {
      const branch = "feat/alpha-pr-a";
      const worker = repo.addWorktree("pr", branch);
      worker.write("feature.txt", "reviewed");
      worker.commitAll("reviewed");
      worker.git("push", "origin", branch);
      const head = worker.git("rev-parse", "HEAD");
      const base = { url: repo.origin, branch: "main", head: repo.git("rev-parse", "HEAD") };
      const options = {
        repo: { common: join(repo.dir, ".git"), projectDir: realpathSync(repo.dir), runner },
        checkout: { path: realpathSync(worker.dir), head, base },
      };
      const f = await heldCrew(tree, null, options);
      const refs = repo.git("ls-remote", "origin");
      const clock = fakeClock();
      f.sample.held = [f.choice.target];
      f.row.labels = f.pr.labels = [];
      const sleep = clock.sleep;
      clock.sleep = async ms => {
        await sleep(ms);
        f.sample.held = [];
        f.row.labels = f.pr.labels = ["hold-for-review"];
      };
      const wake = unwrap(await managedWait(f.input, f.checks, { clock, intervalMs: 10, timeoutMs: 30 }));
      expect(clock.sleeps).toEqual([10]);
      expect(wake).toMatchObject({ settled: true, value: { kind: "close-out", workers: [{ verdict: { kind: "ok" } }] } });

      f.reassign("taras");
      expect(unwrap(await managedCheck(f.input, f.checks))).toMatchObject({ kind: "attention" });
      const tick = () => scheduleWorld(f.input, [f.choice], { ...f.ports, observers: f.checks.observers });
      expect(await tick()).toMatchObject({ ok: true, value: [], check: { kind: "attention" } });
      expect(unwrap(await f.archive())).toMatchObject({ kind: "attention", capacity: "hold" });
      f.reassign("anton");
      expect(await tick()).toMatchObject({ ok: true, value: [], check: { kind: "close-out" } });
      worker.git("switch", "--detach", head);
      expect(unwrap(await f.archive())).toMatchObject({ kind: "attention", capacity: "hold" });
      expect(f.archived).toBeEmpty();
      worker.git("switch", branch);

      expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
      const archive = f.trial.archive!;
      f.trial.archive = (...args) => {
        f.reassign("taras");
        return archive(...args);
      };
      expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", worker: { state: "archive-pending" } });
      expect(f.trial.receipt).toBeDefined();

      const restart = lifecycleFixture(tree, { ...options, sitter: true });
      const [saved] = await restart.stored();
      if (saved?.state !== "archive-pending") throw Error("missing pending archive");
      restart.controller.originUrl = base.url;
      restart.sample.checkouts[0]!.pr = structuredClone(f.pr);
      restart.native.state.status = "completed";
      restart.native.state.loaded = true;
      restart.native.state.report = f.native.state.report;
      restart.reassign("taras");
      expect(unwrap(await restart.reconnect(saved.handle, f.trial.receipt))).toMatchObject({ capacity: "hold" });
      restart.reassign("anton");
      expect(unwrap(await restart.reconnect(saved.handle, f.trial.receipt))).toMatchObject({
        kind: "closed", capacity: "release", verdict: { report: "PR #13 held for review at " + head },
      });
      expect(f.archived).toHaveLength(1);
      expect(await f.stored()).toBeEmpty();
      expect([...restart.calls, ...restart.launched]).toBeEmpty();
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    } finally {
      tree.cleanup();
      repo.cleanup();
    }
  }, 30_000);

  test("private held PR verifies an independent squash before releasing the worker", async () => {
    const repo = create("crew-squash-");
    const tree = createTree("crew-squash-machine-");
    try {
      const branch = "feat/alpha-pr-a";
      const worker = repo.addWorktree("pr", branch);
      worker.write("infra.txt", "first");
      worker.commitAll("first change");
      worker.write("infra.txt", "reviewed");
      worker.commitAll("second change");
      worker.git("push", "origin", branch);
      const head = worker.git("rev-parse", "HEAD");
      const approved = repo.git("rev-parse", "HEAD");
      const base = { url: repo.origin, branch: "main", head: approved };
      const f = await heldCrew(tree, "infra", {
        repo: { common: join(repo.dir, ".git"), projectDir: realpathSync(repo.dir), runner },
        checkout: { path: realpathSync(worker.dir), head, base },
      });
      const independent = repo.clone("external");
      independent.git("merge", "--squash", head);
      independent.commitAll("independent squash");
      const merge = independent.git("rev-parse", "HEAD");
      expect(independent.git("merge-base", head, merge)).toBe(approved);
      expect(independent.git("rev-parse", merge + "^{tree}")).toBe(worker.git("rev-parse", head + "^{tree}"));
      const blocked = async () => {
        expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
        expect(f.archived).toBeEmpty();
        expect(await f.stored()).toEqual([{ state: "owned", handle: f.handle }]);
      };
      const pushMain = (sha: string) => independent.git("push", "--force", "origin", sha + ":refs/heads/main");
      const wrongTree = independent.git("commit-tree", head + "~1^{tree}", "-p", approved, "-m", "partial squash");
      pushMain(wrongTree);
      repo.git("fetch", "origin", "main");
      f.squashed(wrongTree);
      await blocked();

      independent.git("switch", "-c", "replayed", approved);
      independent.git("cherry-pick", "-x", head + "~1", head);
      const replayed = independent.git("rev-parse", "HEAD");
      expect(independent.git("rev-parse", replayed + "^{tree}")).toBe(worker.git("rev-parse", head + "^{tree}"));
      pushMain(replayed);
      repo.git("fetch", "origin", "main");
      f.squashed(replayed);
      await blocked();

      independent.git("push", "--force", "origin", "main", ":" + branch);
      repo.git("fetch", "origin", "main");
      f.squashed(merge);
      const advanced = independent.git("commit-tree", merge + "^{tree}", "-p", merge, "-m", "later work");
      pushMain(advanced);
      expect(repo.git("rev-parse", "origin/main")).toBe(merge);
      await blocked();
      repo.git("fetch", "origin", "main");
      f.merged(merge, advanced);
      await blocked();

      pushMain(merge);
      repo.git("fetch", "origin", "main");
      f.squashed(merge);
      const after = repo.git("ls-remote", "origin");
      expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", verdict: { kind: "waiting", deployment: "infra" } });
      f.checkout.deployment = { status: "live", gate: "infra", mergeCommit: merge };
      expect(f.archived).toBeEmpty();
      expect(unwrap(await f.archive())).toMatchObject({ kind: "closed", capacity: "release",
        verdict: { kind: "ok", report: "PR #13 independently merged at " + merge } });
      expect(f.archived).toHaveLength(1);
      expect(await f.stored()).toBeEmpty();
      expect(repo.git("ls-remote", "origin")).toBe(after);
    } finally {
      tree.cleanup();
      repo.cleanup();
    }
  }, 30_000);

  test("private held PR checks current refs, independent merge, deployment and cleanup in a linked tree", async () => {
    const repo = create("crew-held-pr-");
    const tree = createTree("crew-held-machine-");
    try {
      const branch = "feat/alpha-pr-a";
      const worker = repo.addWorktree("pr", branch);
      worker.write("infra.txt", "release");
      worker.commitAll("infra");
      worker.git("push", "origin", branch);
      const head = worker.git("rev-parse", "HEAD");
      const base = { url: repo.origin, branch: "main", head: repo.git("rev-parse", "HEAD") };
      const f = await heldCrew(tree, "infra", {
        repo: { common: join(repo.dir, ".git"), projectDir: realpathSync(repo.dir), runner },
        checkout: { path: realpathSync(worker.dir), head, base },
      });
      const before = repo.git("ls-remote", "origin");
      expect(await f.observe()).toMatchObject({ capacity: "hold", verdict: { kind: "ok", report: "PR #13 held for review at " + head } });
      expect(repo.git("ls-remote", "origin")).toBe(before);

      // Another checkout changes origin behind the controller's tracking refs.
      const independent = repo.clone("external");
      independent.git("push", "--force", "origin", "HEAD:refs/heads/" + branch);
      expect(worker.git("rev-parse", "origin/" + branch)).toBe(head);
      expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
      worker.git("push", "origin", branch);
      independent.git("merge", "--no-ff", "-m", "independent merge", head);
      const merge = independent.git("rev-parse", "HEAD");
      f.merged(merge);
      expect(await f.observe()).toMatchObject({ kind: "attention" });
      independent.git("push", "origin", "main", ":" + branch);
      repo.git("fetch", "origin", "main");
      const after = repo.git("ls-remote", "origin");
      expect(unwrap(await f.archive())).toMatchObject({ verdict: { kind: "waiting", deployment: "infra" } });
      f.checkout.deployment = { status: "live", gate: "infra", mergeCommit: merge };
      worker.write("infra.txt", "unpublished");
      expect(unwrap(await f.archive())).toMatchObject({ capacity: "hold", kind: "attention" });
      expect(f.archived).toBeEmpty();
      worker.write("infra.txt", "release");
      expect(unwrap(await f.archive())).toMatchObject({ kind: "closed", capacity: "release" });
      expect(f.archived).toHaveLength(1);
      expect(await f.stored()).toBeEmpty();
      expect(repo.git("ls-remote", "origin")).toBe(after);
    } finally {
      tree.cleanup();
      repo.cleanup();
    }
  }, 30_000);

  test("worker lifecycle retains a user continuation across linked controllers during terminal verification", async () => {
    const repo = create("worker-lifecycle-");
    const tree = createTree("lifecycle-machine-");
    try {
      const common = join(repo.dir, ".git");
      const fixture = (dir: string) => lifecycleFixture(tree, { repo: { common, projectDir: realpathSync(dir), runner } });
      const first = fixture(repo.dir);
      const second = fixture(repo.addWorktree("linked", "next").dir);
      const before = repo.git("ls-remote", "origin");
      const handle = await first.owned();
      expect(await second.stored()).toEqual([{ state: "owned", handle }]);
      const { state, ports, calls } = second.native;
      state.flags = ["waitingOnUserInput"];
      expect(unwrap(await second.reconnect(handle))).toMatchObject({ kind: "attention", reason: "input" });
      state.flags = [];
      state.status = "completed";
      const evidence = ports.evidence;
      ports.evidence = saved => {
        const proof = evidence(saved);
        return { ...proof, closeOut(signal) {
          state.later = true;
          return proof.closeOut(signal);
        } };
      };
      expect(unwrap(await second.reconnect(handle))).toMatchObject({
        kind: "attention", reason: "unowned continuation", capacity: "hold",
      });
      const superseded = { state: "superseded", handle } as const;
      expect(await first.stored()).toEqual([superseded]);
      expect(await second.stored()).toEqual([superseded]);
      first.native.calls.length = 0;
      expect(unwrap(await first.reconnect(handle))).toMatchObject({ capacity: "hold", worker: superseded });
      expect(first.native.calls).toBeEmpty();
      expect(calls.filter(c => c.method === "thread/resume")).toHaveLength(1);
      expect(second.calls).toBeEmpty();
      expect((await first.start()).ok).toBeFalse();
      expect(first.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      expect(repo.git("ls-remote", "origin")).toBe(before);
    } finally {
      tree.cleanup();
      repo.cleanup();
    }
  }, 30_000);
}
