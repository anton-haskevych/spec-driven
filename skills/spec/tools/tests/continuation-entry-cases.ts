import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { nextSessions } from "../launch/routing";
import { readPlans } from "../plan/read-plans";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { SourceRef } from "../runtime/sessions";
import type { ManagedTarget } from "../trees/managed-state";
import { continuationFixture } from "./continuation-fixture";
import type { TestRepo } from "./git-repo";
import { numberedBatchCases } from "./interactive-delivery-cases";
import { managedFixture, managedTreeDeps } from "./managed-tree-fixture";
import { claudeSource } from "./runtime-claim-factories";

export function continuationEntryCases(repoWithOrigin: (prefix: string) => TestRepo, isolatedRunner: Runner) {
  describe("numbered continuation entry", () => {
    let repo: TestRepo;
    let fixture: ReturnType<typeof managedFixture>;

    beforeAll(() => {
      repo = repoWithOrigin("numbered-continuation-");
      const dir = "docs/specs/alpha/";
      repo.write(dir + "CLAUDE.md", "---\nstatus: active\n---\n");
      const lines = ["A", "B", "C", "A"].map((group, i) => {
        const file = "phases/phase-" + (i + 1) + ".md";
        repo.write(dir + file, "---\npr: " + group + "\n---\n- [ ] item\n");
        return "- [ ] Phase " + (i + 1) + " — Work → `" + file + "`\n";
      });
      repo.write(dir + "progress.md", lines.join(""));
      repo.commitAll("three open phases");
      fixture = managedFixture(repo, "feat/alpha-pr-a");
    });
    beforeEach(() => fixture.snapshot.restore());
    afterAll(() => fixture.snapshot.cleanup());

    function setup(source: SourceRef, host?: string, reply = "1", targets = [fixture.target]) {
      const { project } = fixture;
      const workspace = managedTreeDeps(project, repo.root, isolatedRunner, () => {
        const plans = readPlans(gitAt(project, isolatedRunner), { fetch: false, now: new Date() });
        const state = plans.state({ name: "alpha", dir: join(project, "docs/specs/alpha") });
        return { baseStates: new Map([["alpha", state]]) };
      });
      const candidate = inspectCandidate(join(import.meta.dir, "../../../.."));
      if (!candidate.ok) throw Error(candidate.reason);
      return continuationFixture({ project, targets, workspace, candidate: candidate.value, source, host, reply });
    }

    function additionalTree(group: string): ManagedTarget {
      const branch = "feat/alpha-pr-" + group;
      const path = join(fixture.target.path, "..", group);
      repo.git("worktree", "add", "-q", "-b", branch, path, fixture.target.head);
      return { ...fixture.target, path, branch };
    }

    numberedBatchCases(() => setup(LOCAL_CODEX, undefined, "2 1 3", [fixture.target, additionalTree("b"), additionalTree("c")]));
    const pending = () => pendingInteractiveLaunches(join(fixture.project, ".git/spec-board"));

    test("a dirty second checkout stops every selected launch and names the blocked row", async () => {
      const second = additionalTree("b");
      const f = setup(LOCAL_CODEX, "claude", "1 2", [fixture.target, second]);
      const local = join(second.path, "preserve.txt");
      writeFileSync(local, "someone else's changes");
      const result = await f.run();
      expect(f.terminal.calls).toEqual([]);
      expect(f.codex.calls).toEqual([]);
      expect(pending()).toEqual({ ok: true, value: [] });
      expect(readFileSync(local, "utf8")).toBe("someone else's changes");
      expect(result).toMatchObject({ ok: false, number: 2 });
      if (result.ok) throw Error("unexpected delivery");
      expect(result.reason).toContain("Row 2");
      expect(result.reason).toContain(second.path);
      expect(result.reason).toContain("dirty");
      f.choice.reply = "1";
      expect((await f.run()).ok).toBeFalse();
      expect(f.terminal.calls).toBeEmpty();
      const separate = setup(LOCAL_CODEX, "claude", "1", [fixture.target, second]);
      expect(await separate.run()).toMatchObject({ ok: true, acknowledged: [{ number: 1, target: { cwd: fixture.target.path } }] });
      expect(separate.terminal.calls).toHaveLength(1);
    }, 30_000);

    test("a stale later assignment refuses the whole selection before opening a Codex session", async () => {
      const second = additionalTree("b");
      const f = setup(claudeSource, "codex", "1 2", [fixture.target, second]);
      repo.git("-C", second.path, "switch", "-q", "-c", "unrelated");
      expect(await f.run()).toMatchObject({ ok: false, number: 2, reason: expect.stringContaining(second.path) });
      expect(f.codex.events.connections).toBe(0);
      expect(f.terminal.calls).toBeEmpty();
      expect(pending()).toEqual({ ok: true, value: [] });
      expect(repo.git("-C", second.path, "branch", "--show-current")).toBe("unrelated");
    }, 30_000);

    test("changing a host approval during the checks cannot redirect any selected row", async () => {
      const f = setup(LOCAL_CODEX, "claude", "2 1", [fixture.target, additionalTree("b")]);
      let reads = 0;
      f.deps.readApprovedChoice = async () => {
        if (++reads >= 2) f.approval.host = "codex";
        return { ok: true, value: f.approval };
      };
      expect(await f.run()).toMatchObject({ ok: false, reason: expect.stringContaining("approved selection changed") });
      expect(f.codex.events.connections).toBe(0);
      expect(f.terminal.calls).toBeEmpty();
      expect(pending()).toEqual({ ok: true, value: [] });
    }, 30_000);

    test("independent selections keep original numbers, order, host and one reservation per checkout", async () => {
      const second = additionalTree("b");
      const targets = [fixture.target, second];
      const f = setup(LOCAL_CODEX, "claude", "3 2 1", targets);
      const rows = f.current.lanes.ready;
      rows.push({ ...rows[0]!, phase: "4" });
      f.choice.latest = nextSessions(f.routing.session, f.current, rows);
      f.approval.latest = structuredClone(f.choice.latest);
      const result = await f.run();
      expect(result).toMatchObject({ ok: true, deferred: [1], acknowledged: [
        { number: 3, target: { phase: "4", cwd: fixture.target.path, installation: { source: claudeSource } } },
        { number: 2, target: { phase: "2", cwd: second.path, installation: { source: claudeSource } } },
      ] });
      expect(f.terminal.calls.map(call => call.at(-2))).toEqual([fixture.target.path, second.path]);
      expect(f.codex.events.connections).toBe(0);
      const records = pending();
      if (!records.ok) throw Error(records.reason);
      expect(new Set(records.value.map(row => row.id)).size).toBe(2);
      const replay = setup(claudeSource, "codex", "2 1", targets);
      expect(await replay.run()).toMatchObject({ ok: false, number: 2, reason: expect.stringContaining("pending") });
      expect(replay.codex.events.connections).toBe(0);
      expect(pending()).toEqual(records);
    }, 30_000);

    test("a checkout becoming dirty after the first send stops the rest and preserves the receipt", async () => {
      const targets = [fixture.target, additionalTree("b"), additionalTree("c")];
      const f = setup(claudeSource, undefined, "1 2 3", targets);
      const local = join(targets[1]!.path, "keep");
      const calls: string[][] = [];
      f.deps.claude.runner = { run(argv) {
        calls.push([...argv]);
        writeFileSync(local, "new local work");
        return { code: 0, stdout: "", stderr: "" };
      } };
      expect(await f.run()).toMatchObject({ ok: false, number: 2, skipped: [3],
        acknowledged: [{ number: 1, target: { cwd: fixture.target.path } }] });
      expect(pending()).toMatchObject({ ok: true, value: [{ target: { phase: "1" } }] });
      expect((await f.run()).ok).toBeFalse();
      expect(calls).toHaveLength(1);
      expect(readFileSync(local, "utf8")).toBe("new local work");
    }, 30_000);

    for (const source of [LOCAL_CODEX, claudeSource]) {
      for (const host of [undefined, source === LOCAL_CODEX ? "claude" : "codex"]) {
        test(source.runtime + " to " + (host ?? "same host") + " delivers the numbered phase once", async () => {
          const { run, codex, terminal } = setup(source, host);
          const { path } = fixture.target;
          const selected = (host ?? source.runtime) === "codex" ? LOCAL_CODEX : claudeSource;
          const target = { spec: "alpha", phase: "1", mode: "execute", cwd: path, installation: { source: selected } };
          expect(await run()).toMatchObject({ ok: true, acknowledged: [{ number: 1, kind: "acknowledged", target }] });
          expect(pending()).toMatchObject({ ok: true, value: [{ target }] });
          expect((await run()).ok).toBeFalse();
          if (selected === LOCAL_CODEX) {
            expect(codex.events).toMatchObject({ connections: 1, closed: 1 });
            expect(codex.calls.filter(c => c.method === "thread/start")).toEqual([{ method: "thread/start", params: { cwd: path } }]);
            expect(codex.calls.filter(c => c.method === "turn/start")).toMatchObject([{ params: { threadId: "fresh", input: [
              { type: "text", text: expect.stringContaining('"request":"execute alpha 1"') },
              { type: "skill", name: "spec" },
            ] } }]);
            expect(terminal.calls).toEqual([]);
          } else {
            expect(codex.events.connections).toBe(0);
            expect(terminal.calls).toEqual([["tmux", "new-window", "-d", "-n", "alpha execute 1", "-c", path,
              "claude -n 'alpha execute 1' '/spec-driven:spec execute alpha 1'"]]);
          }
        });
      }
    }

    test("the leased read refuses a newly blocked row before reserving or starting a thread", async () => {
      const f = setup(LOCAL_CODEX);
      f.deps.readApprovedChoice = async () => {
        f.current.lanes.ready[0]!.treeBusy = "claimed";
        return { ok: true, value: f.approval };
      };
      expect(await f.run()).toMatchObject({ ok: false, reason: expect.stringContaining("free existing tree") });
      expect(f.codex.calls).toEqual([]);
      expect(pending()).toEqual({ ok: true, value: [] });
    });

    test("a changed approved phase at the last session refresh stops dispatch", async () => {
      const f = setup(LOCAL_CODEX);
      let reads = 0;
      f.deps.readApprovedChoice = async () => {
        if (++reads > 1) f.approval.latest.rows[0]!.phase = "4";
        return { ok: true, value: f.approval };
      };
      expect(await f.run()).toMatchObject({ ok: false, reason: expect.stringContaining("approved selection changed") });
      expect(f.codex.calls).toEqual([]);
      expect(pending()).toEqual({ ok: true, value: [] });
    });

    test("the original row number survives reranking and defers other work in that tree", async () => {
      const f = setup(LOCAL_CODEX, undefined, "2 1");
      const rows = f.current.lanes.ready;
      rows.unshift({ ...rows[0]!, phase: "4" });
      f.choice.latest = nextSessions(f.routing.session, f.current, rows);
      f.approval.latest = structuredClone(f.choice.latest);
      rows.reverse();
      expect(await f.run()).toMatchObject({
        ok: true, acknowledged: [{ number: 2, target: { phase: "1" } }], deferred: [1],
      });
      expect(f.codex.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
    });

    test("a missing first turn reply leaves a pending launch even across a switch", async () => {
      const f = setup(claudeSource, "codex");
      f.codex.events.lose = "turn/start";
      expect(await f.run()).toMatchObject({ ok: false, kind: "outcome-unknown", number: 1, id: expect.any(String) });
      const retry = setup(claudeSource);
      expect((await retry.run()).ok).toBeFalse();
      expect(retry.terminal.calls).toEqual([]);
      expect(f.codex.calls.filter(call => call.method === "turn/start")).toHaveLength(1);
      expect(pending()).toMatchObject({ ok: true, value: [{ target: { phase: "1" } }] });
    });

    test("an uncertain second delivery retains the first receipt and stops before the third", async () => {
      const targets = [fixture.target, additionalTree("b"), additionalTree("c")];
      const f = setup(claudeSource, undefined, "start 2 and 1 and 3", targets);
      const calls: string[][] = [];
      f.deps.claude.runner = { run(argv) {
        calls.push([...argv]);
        if (calls.length === 1) f.current.lanes.ready.splice(1, 1);
        return { code: calls.length === 1 ? 0 : 1, stdout: "", stderr: "" };
      } };
      expect(await f.run()).toMatchObject({
        ok: false, kind: "outcome-unknown", number: 1, target: { phase: "1" }, skipped: [3],
        acknowledged: [{ number: 2, target: { phase: "2", cwd: targets[1]!.path } }],
      });
      expect(calls.map(argv => argv.at(-1))).toEqual([
        "claude -n 'alpha execute 2' '/spec-driven:spec execute alpha 2'",
        "claude -n 'alpha execute 1' '/spec-driven:spec execute alpha 1'",
      ]);
      const replay = setup(claudeSource, undefined, "3 1", targets);
      expect((await replay.run()).ok).toBeFalse();
      expect(replay.terminal.calls).toEqual([]);
      expect(pending()).toMatchObject({ ok: true, value: [expect.anything(), expect.anything()] });
    }, 30_000);
  });
}
