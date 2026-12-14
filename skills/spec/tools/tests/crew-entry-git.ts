import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { reserveWorker } from "../crew/reservations";
import { crewFixture } from "./crew-entry-fixture";
import { crewStatusCase } from "./crew-status-git";
import { offer, unwrap } from "./crew-tick-fixture";
import type { TestRepo } from "./git-repo";
import { createTree, type Tree } from "./tree";

export function crewEntryChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  test("fresh private crew status reports the registered worker question and independent capacity", async () => {
    const repo = create("crew-status-");
    try { await crewStatusCase(repo, runner); }
    finally { repo.cleanup(); }
  }, 90_000);
  describe.each(["hold", "auto", "lost", "pending"])("one-spec controller %s", scenario => {
    let tree: Tree;
    let repo: TestRepo;
    let linked: string;
    beforeAll(() => {
      tree = createTree("crew-controller-");
      repo = create("crew-entry-");
      linked = repo.addWorktree("linked", "next").dir;
    });
    afterAll(() => { repo?.cleanup(); tree?.cleanup(); });

    function fixture(dir: string) {
      const current = crewFixture(tree, {
        sitter: true, repo: { projectDir: realpathSync(dir), common: join(repo.dir, ".git"), runner },
      });
      current.sample.projectShip = "auto";
      if (scenario === "auto") {
        current.request.mode = "auto";
        current.state.request += " auto";
        current.state.answer = "Yes, resume in auto";
      }
      return current;
    }

    test("a paused run keeps prior workers and a restarted controller never resends an approved start", async () => {
      const f = fixture(repo.dir);
      const old = scenario === "pending" ? unwrap(await reserveWorker(f.ctx, offer("alpha", "2").request)) : undefined;
      if (old) f.request.choices = [];
      const unchanged = repo.git("ls-remote", "origin");
      f.sample.run.state = f.sample.state = "paused";
      const approval = await f.ask();
      expect(approval.remaining).toEqual(old ? [old] : []);
      const request = f.ports.codex.request;
      f.ports.codex.request = async (call, signal) => {
        const result = await request(call, signal);
        if (call.method === "turn/start" && scenario === "lost") throw Error("lost first turn");
        return result;
      };
      const result = unwrap(await f.run());
      expect(result.kind).toBe(scenario === "lost" || old ? "reconcile" : "scheduled");
      const resumed = fixture(linked);
      const stored = await resumed.stored();
      expect(result.remaining).toEqual(stored);
      expect(stored).toHaveLength(1);
      if (old) expect(stored).toEqual([old]);
      else {
        const task = f.calls.find(c => c.method === "turn/start");
        expect(task?.input[0].text).toContain(scenario === "auto" ? '"request":"babysit alpha A"' : "babysit alpha A hold");
        expect(stored[0]?.state).toBe(scenario === "lost" ? "outcome-unknown" : "owned");
      }
      resumed.state.version = f.state.version;
      resumed.state.question = approval.question;
      resumed.controller.selectionId = "answer";
      resumed.request.action = "confirm-resume";
      expect((await resumed.run()).ok).toBeFalse();
      expect(resumed.calls).toEqual([]);
      expect(await resumed.stored()).toEqual(stored);
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(old ? 0 : 1);
      expect(repo.git("ls-remote", "origin")).toBe(unchanged);
    }, 25_000);
  });
}
