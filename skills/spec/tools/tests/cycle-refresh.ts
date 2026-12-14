import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { AsyncRunner, Runner } from "../core/run";
import { runInstalledCycle, type InstalledCyclePort, type InstalledCycleRequest } from "../runtime/codex/installed-cycle";
import { managedEnd } from "../runtime/codex/managed-end";
import { enterManaged } from "../runtime/codex/managed-entry";
import { runSharedCycle } from "../runtime/codex/shared-cycle";
import { runSharedHandoff } from "../runtime/codex/shared-handoff";
import type { SessionSnapshot } from "../runtime/sessions";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { claimant, runtimeSession } from "./runtime-claim-factories";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";

type Deps = NonNullable<Parameters<typeof runInstalledCycle>[2]>;
const invalid = { ok: false, reason: "unavailable" } as const;
const unexpected = async (): Promise<never> => { throw Error("unexpected route"); };

function setup(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner) {
  const op = fixture(repo, "branch");
  const { cwd, board, claims } = ports(repo, claimant, op.generation, { runner, asyncRunner });
  const { own, holder } = claims;
  const common = join(cwd, ".git");
  const [claude, codex] = board.installations;
  if (!claude || !codex) throw Error("missing candidate pair");
  const { root: codexRoot, revision } = codex.candidate;
  const claudeRoot = claude.candidate.root;
  const executionPath = join(codexRoot, "skills/spec/SKILL.md");
  const base = { ...op, expectedOwn: own, cwd, executionPath, revision };
  const args = ["--request", "execute alpha 1", "--skill", executionPath, "--revision", revision];
  const mirror = join(cwd, claimPath);
  const other = join(common, "spec-board/claims/beta#2.json.lock");
  const state = { turn: "first", change: false, switched: false, locked: 0, competing: false };
  const port: InstalledCyclePort = {
    read: unexpected,
    async authorize(scope) {
      const completed = scope.priorTurn ? { completed: scope.priorTurn } : {};
      return { ok: true, value: { scope, approved: true, restarted: true, turn: state.turn, ...completed } };
    },
  };
  const initial: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd, status: "busy" })],
    coverage: board.installations.map(({ source }) => ({ state: "complete", source })),
  };
  const workspace = { snapshot: initial, startDirs: new Map(), claudeProcesses: new Map() };
  const native: Deps["native"] = async () => ({ ok: true, value: {
    own, holder, common, initial, initialStartDirs: workspace.startDirs, initialClaudeProcesses: workspace.claudeProcesses,
    async refreshWorkspace() { return { ok: true, value: workspace }; },
    async refreshSessions() { return { ok: true, value: initial }; },
    async read() {
      const result = await claims.read();
      return result.ok ? { ok: true, value: { ...result.value, ...workspace } } : result;
    },
  } });
  const deps: Deps = {
    runner, native,
    async select() {
      return { ok: true, value: { own, cwd, revision, codexRoot, claudeRoot, runtime: "codex", selectionId: state.turn } };
    },
    async actor() { return { ok: true, value: { common, holder } }; },
    host: () => async (dir, source) => {
      const caller = source.runtime === "codex";
      if (caller && existsSync(mirror + ".lock") && existsSync(join(common, "spec-board/workspace.lock"))) {
        state.locked++;
        if (state.change) state.switched = true;
        if (state.competing) writeFileSync(other, "other writer", { flag: "wx" });
      }
      const selectionId = state.switched ? "replacement" : state.turn;
      const loaded = { kind: "codex-skill", path: executionPath, revisionAtLoad: revision, selectionId } as const;
      const root = caller ? codexRoot : claudeRoot;
      return { ok: true, value: { source, cwd: dir, state: "complete",
        installations: [{ id: "spec-driven@fixture", enabled: true, version: "test", root }],
        sessions: caller ? [{ ref: own, cwd, loaded: [loaded] }] : [] } };
    },
    writer(_, generation, verify) { return generation === op.generation ? claims.verifyWriter(verify) : invalid; },
    async connect() {
      return { ok: true, value: { close() {}, async request(method) {
        if (method === "thread/read") return { ok: true, value: { thread: {
          ...nativeThread(own.id, cwd).thread, status: { type: "active", activeFlags: [] },
        } } };
        if (method !== "thread/turns/list") return invalid;
        const past = state.turn === "first" ? [] : [{ id: "first", status: "completed" }];
        return { ok: true, value: { data: [{ id: state.turn, status: "inProgress" }, ...past], nextCursor: null } };
      } } };
    },
    async start(input, _, readers) {
      return runSharedCycle(input, {
        runner, sync: unexpected, edit: unexpected, claude: unexpected,
        async codex({ managed }) { return { ok: true, value: { ...managed, cwd, runtime: "codex" } }; },
        async enter({ operation }, bound) {
          if (!bound) throw Error("missing cycle reader");
          const fresh = await bound(cwd, "codex");
          if (!fresh.ok) return fresh;
          return enterManaged(cwd, operation, { claims: { ...claims, read: fresh.value.read }, board });
        },
      }, readers);
    },
    async handoff(input, _, readers) {
      if (!readers) throw Error("missing handoff reader");
      const fresh = await readers(cwd, "codex");
      if (!fresh.ok) return fresh;
      return runSharedHandoff(input, {
        ...claims, installations: board.installations, inspectCandidate: board.inspectCandidate, read: fresh.value.read,
        async cycle({ operation }, bound) {
          if (!bound || operation.action !== "handoff") throw Error("missing release reader");
          const latest = await bound(cwd, "codex");
          if (!latest.ok) return latest;
          return managedEnd(cwd, operation, { ...claims, read: latest.value.read });
        },
      }, readers);
    },
  };
  const send = (request: InstalledCycleRequest) => runInstalledCycle(request, port, deps);
  return { state, mirror, other, base, send, start: () => send({ ...base, args, action: "execute" }) };
}

export function cycleRefreshChecks(create: (prefix: string) => TestRepo, isolated: Runner, git: AsyncRunner) {
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  const runner = routeGh(stubRunner([[["gh", "pr", "view", "feat/alpha"], { code: 1, stderr: "no pull requests found" }]]), isolated);
  describe.each(["claim", "competing", "release", "stable"])("installed cycle refresh %s", stage => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("cycle-refresh-"); });
    afterAll(() => repo.cleanup());
    test("checks the selected turn under the claim lock and preserves the last verified ownership", async () => {
      const { state, mirror, other, base, start, send } = setup(repo, runner, asyncRunner);
      const ref = claimRef(base.target.spec, base.target.phase);
      const remote = () => repo.git("ls-remote", "origin", ref);
      state.change = stage === "claim";
      state.competing = stage === "competing";
      const result = await start();
      expect(state.locked).toBeGreaterThan(0);
      if (stage === "claim" || stage === "competing") {
        expect(state.switched).toBe(stage === "claim");
        if (stage === "competing") expect(readFileSync(other, "utf8")).toBe("other writer");
        expect(result.ok).toBeFalse();
        expect(remote()).toBe("");
        expect(existsSync(mirror)).toBeFalse();
        return;
      }
      if (!result.ok || result.value.kind !== "ready") throw Error("lost entry");
      const before = remote();
      expect(before).not.toBe("");
      const local = readFileSync(mirror, "utf8");
      const note = "Continue after this turn.\n";
      repo.write("docs/specs/alpha/in-flight/phase-1.md", note);
      repo.commitAll("handoff");
      state.change = stage === "release";
      state.turn = "second";
      state.locked = 0;
      const head = repo.git("rev-parse", "HEAD");
      const end = await send({ ...base, action: "handoff", head, plan: { kind: "files" }, note, receipt: result.value.receipt });
      expect(state.locked).toBeGreaterThan(0);
      expect(state.switched).toBe(stage === "release");
      expect(end.ok).toBe(stage === "stable");
      expect(remote()).toBe(stage === "release" ? before : "");
      expect(repo.git("--git-dir", repo.origin, "rev-parse", base.target.branch)).toBe(head);
      if (stage === "release") expect(readFileSync(mirror, "utf8")).toBe(local);
      else expect(existsSync(mirror)).toBeFalse();
    }, 90_000);
  });
}
