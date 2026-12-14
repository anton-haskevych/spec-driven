import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { buildBoard } from "../board/lanes";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runContinuationEntry } from "../launch/continuation-entry";
import type { InteractivePrEvidence } from "../launch/interactive-pr";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { readPlans } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { SourceRef } from "../runtime/sessions";
import { baseRef, boardInputs, NOW, prRow, specFixture, workspaceView } from "./board-factories";
import { continuationFixture } from "./continuation-fixture";
import type { TestRepo } from "./git-repo";
import { interactivePrCases } from "./interactive-pr-cases";
import { continuationReceiver } from "./interactive-receiver-cases";
import { managedFixture, managedTreeDeps } from "./managed-tree-fixture";
import { prView } from "./pr-factories";
import { sessionKey } from "../runtime/identity";
import { claudeSource, runtimeSession } from "./runtime-claim-factories";

export function continuationPrCases(repoWithOrigin: (prefix: string) => TestRepo, runner: Runner) {
  interactivePrCases(runner);
  describe("interactive PR continuation", () => {
    let repo: TestRepo;
    let fixture: ReturnType<typeof managedFixture>;
    const dir = "docs/specs/alpha";
    const progress = "- [ ] Phase 1 — Work → `phases/phase-1.md`\n";
    const name = "alpha babysit A";
    const number = 12;
    beforeAll(() => {
      repo = repoWithOrigin("pr-continuation-");
      repo.write(dir + "/CLAUDE.md", "---\nstatus: active\nowner: Anton\n---\n");
      repo.write(dir + "/phases/phase-1.md", "---\npr: A\n---\n- [ ] item\n");
      repo.write(dir + "/progress.md", progress);
      repo.commitAll("open phase");
      fixture = managedFixture(repo, "feat/alpha-pr-a");
    });
    beforeEach(() => fixture.snapshot.restore());
    afterAll(() => fixture.snapshot.cleanup());

    function setup(source: SourceRef = LOCAL_CODEX, host?: string, hold = true, publish = true) {
      const { project, linked } = fixture;
      linked.write(dir + "/progress.md", progress.replace("[ ]", "[x]"));
      linked.write(dir + "/phases/phase-1.md", "---\npr: A\n---\n- [x] item\n");
      linked.commitAll("finish phase on PR branch");
      const target = { ...fixture.target, head: linked.git("rev-parse", "HEAD") };
      const { path, branch, head, base } = target;
      if (publish) linked.git("push", "-q", "origin", "HEAD:" + branch);
      const plans = readPlans(gitAt(project, runner), { fetch: false, now: new Date() });
      const state = (root: string) => plans.state({ name: "alpha", dir: join(root, dir) });
      const published = state(project);
      const checkout = state(path);
      const workspace = managedTreeDeps(project, repo.root, runner, () => ({ baseStates: new Map([["alpha", published]]) }));
      const installed = inspectCandidate(join(import.meta.dir, "../../../.."));
      if (!installed.ok) throw Error(installed.reason);
      const candidate = installed.value;
      const control = continuationFixture({ project, targets: [target], workspace, candidate, source, host });
      const { routing, codex, deps } = control;
      const spec = specFixture("alpha", { phases: published.phases, meta: { owner: "Anton" } });
      routing.board = buildBoard(boardInputs([spec], {
        currentPath: project, base: baseRef({ sha: base.head }), sessions: { ok: true, value: [] },
        workspaces: [workspaceView(path, [{ ...spec, state: checkout }], { branch })],
        prs: { ok: true, value: [prRow({ number, branch, headRefOid: head })] },
      }), NOW, "Anton H");
      const pr: InteractivePrEvidence["pr"] = {
        ...prView({ number, headRefName: branch, headRefOid: head }),
        origin: base.url, crossRepository: false, baseRefOid: base.head, labels: [], review: "none", deployment: "clear",
      };
      const choice = { mode: "babysit" as const, session: routing.session, spec: "alpha", group: "A", owner: "Anton",
        number, head, cwd: path, hold, host };
      const approved = structuredClone(choice);
      deps.readApprovedChoice = async () => ({ ok: true, value: approved });
      const read = deps.workspace.read;
      deps.workspace.read = async () => {
        const result = await read();
        if (!result.ok) return result;
        const { worktrees, snapshot } = result.value;
        const babysit: InteractivePrEvidence = { ...routing, node: spec.node, pr, launch: {
          installation: routing.installations.find(i => i.source.runtime === (host ?? source.runtime))!,
          published: specLayout(published), checkout: specLayout(checkout), clean: true, snapshot, worktrees,
          placement: { kind: "found", path, branch },
        } };
        return { ok: true, value: { ...result.value, babysit } };
      };
      codex.replies.set("thread/read", { thread: { ...codex.thread, name } });
      deps.refreshPr = async root => {
        const receiver = runtimeSession(root, { cwd: path, status: "idle" });
        const snapshot = { ...control.snapshot, sessions: [...control.snapshot.sessions, receiver] };
        const startDirs = new Map([[sessionKey(routing.session), project], [sessionKey(root), path]]);
        return { ok: true, value: { snapshot, startDirs } };
      };
      const run = () => runContinuationEntry(project, choice, deps);
      return { control: { ...control, run }, project, target, candidate, choice, approved, pr, spec };
    }

    const pending = () => pendingInteractiveLaunches(join(fixture.project, ".git/spec-board"));
    for (const source of [LOCAL_CODEX, claudeSource]) {
      for (const host of [undefined, source === LOCAL_CODEX ? "claude" : "codex"]) {
        test(source.runtime + " to " + (host ?? "same host") + " preserves the exact held PR", async () => {
          const { control, target } = setup(source, host);
          const selected = host ?? source.runtime;
          const result = await control.run();
          if (!result.ok) throw Error(result.reason);
          const identity = { mode: "babysit", prNumber: number, group: "A", hold: true, commit: target.head,
            cwd: target.path, installation: { source: { runtime: selected } } };
          expect(result.acknowledged).toMatchObject([{ number, target: identity }]);
          expect(pending()).toMatchObject({ ok: true, value: [{ target: identity }] });
          expect((await control.run()).ok).toBeFalse();
          if (selected === "claude") {
            expect(control.codex.events.connections).toBe(0);
            expect(control.terminal.calls).toEqual([["tmux", "new-window", "-d", "-n", name, "-c", target.path,
              "claude -n 'alpha babysit A' '/spec-driven:spec babysit alpha A hold'"]]);
          } else {
            const turns = control.codex.calls.filter(c => c.method === "turn/start");
            expect(turns).toHaveLength(1);
            expect(JSON.stringify(turns[0]?.params.input)).toContain("babysit alpha A hold");
            expect(control.terminal.calls).toEqual([]);
          }
        });
      }
    }

    test("lost acknowledgement retains the exact PR, group, head and effective hold through native proof", async () => {
      const { project, target, control, candidate, spec } = setup(claudeSource, "codex", false);
      spec.node.meta.ship = "hold-for-review";
      const f = await continuationReceiver(project, target, control, candidate, name, "turn/start");
      const content = f.proof.message.item.content;
      if (!Array.isArray(content) || !isRecord(content[0]) || typeof content[0].text !== "string") throw Error("missing message");
      const text = content[0].text;
      const payload = parseJson(text.split("\n")[1] ?? "");
      if (!isRecord(payload)) throw Error("missing PR payload");
      expect(payload).toMatchObject({ request: "babysit alpha A hold", prNumber: number, commit: target.head, group: "A", hold: true });
      for (const change of [{ group: "B" }, { prNumber: 14 }, { commit: target.base.head }, { hold: false },
        { request: "execute alpha 1" }, { request: "babysit alpha A" }]) {
        content[0].text = text.replace(JSON.stringify(payload), JSON.stringify({ ...payload, ...change }));
        expect((await f.receive()).ok).toBeFalse();
      }
      content[0].text = text;
      expect((await f.receive()).ok).toBeTrue();
      expect(await f.reconcile()).toMatchObject({ ok: true, value: { kind: "observed", target: { prNumber: number, hold: true } } });
      expect((await control.run()).ok).toBeFalse();
      expect(control.codex.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
    }, 30_000);

    test("a PR with no published branch cannot reserve or start a babysitter", async () => {
      const { control } = setup(LOCAL_CODEX, undefined, true, false);
      expect(await control.run()).toMatchObject({ ok: false, reason: expect.stringContaining("no longer published") });
      expect(control.codex.calls).toEqual([]);
      expect(pending()).toEqual({ ok: true, value: [] });
    });

    test("changed approval, PR evidence and policy stop before reserving or sending", async () => {
      const { control, approved, choice, pr, spec } = setup(LOCAL_CODEX, undefined, false);
      for (const patch of [{ group: "B" }, { number: 13 }, { head: fixture.target.base.head }, { hold: true }, { host: "claude" }]) {
        Object.assign(approved, patch);
        expect((await control.run()).ok).toBeFalse();
        Object.assign(approved, choice);
      }
      control.deps.readApprovedChoice = async () => {
        pr.number = 14;
        return { ok: true, value: approved };
      };
      expect((await control.run()).ok).toBeFalse();
      pr.number = number;
      control.deps.readApprovedChoice = async () => {
        spec.node.meta.ship = "hold-for-review";
        return { ok: true, value: approved };
      };
      expect((await control.run()).ok).toBeFalse();
      expect(control.codex.calls).toEqual([]);
      expect(pending()).toEqual({ ok: true, value: [] });
    });
  });
}
