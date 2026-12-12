import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import type { Reservation } from "../claims/managed";
import { claimRef } from "../claims/remote-payload";
import { readOriginClaims } from "../claims/remote-read";
import type { OwnershipDeps } from "../commands/managed-ownership";
import type { AsyncRunner, Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { runInstalledCycle } from "../runtime/codex/installed-cycle";
import { installedSelection, installedWriterHost } from "../runtime/codex/installed-selection";
import { runJoinedCycle, type JoinedCyclePort, type JoinedCycleRequest } from "../runtime/codex/joined-cycle";
import { managedEnd } from "../runtime/codex/managed-end";
import { enterManaged } from "../runtime/codex/managed-entry";
import type { PairedBoardDeps } from "../runtime/codex/paired-board";
import { runSharedCycle } from "../runtime/codex/shared-cycle";
import { runSharedHandoff } from "../runtime/codex/shared-handoff";
import type { RuntimeId } from "../runtime/sessions";
import { verifyWriter } from "../runtime/writer-contract";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { joinedFixture } from "./shared-handoff";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";

const unexpected = async (): Promise<never> => { throw Error("unexpected dispatch"); };
const denied = { ok: false, reason: "unconfirmed" } as const;
const note = "Carry the joined task forward.\n";
type Cycle = NonNullable<Parameters<typeof runInstalledCycle>[2]>;

export async function setup(repo: TestRepo, isolated: Runner, asyncRunner: AsyncRunner,
  pair: ReturnType<typeof pairedFixture>, runtime: RuntimeId, existing?: ReturnType<typeof joinedFixture>["target"]) {
  const { cwd, common, activity, revision, installations, generation } = pair;
  const actor = await pair.caller(runtime);
  expect(await actor.release()).toEqual({ ok: true, value: "released" });
  const target = existing ?? joinedFixture(repo, isolated).target;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
    schemaVersion: 1, generation, installations, originKey: actor.base.expected.originKey,
  }));
  const runner = routeGh(stubRunner([[["gh", "pr", "view", target.branch], { code: 1, stderr: "no pull requests found" }]]),
    actor.deps.runner);
  const init = await actor.deps.readers(cwd, runtime);
  if (!init.ok) throw Error(init.reason);
  const { own, holder, initial, initialClaudeProcesses } = init.value;
  const readers: PairedBoardDeps["readers"] = async () => ({ ok: true, value: {
    ...init.value,
    async read() {
      const inputs = await loadRuntimeBoardInputs(cwd, { local: false }, {
        runner, asyncRunner, legacySource: CLAUDE_CODE_SOURCE,
        remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
        readers: initial.coverage.map(entry => ({ source: entry.source, read: async () => ({
          sessions: initial.sessions.filter(s => s.ref.source.runtime === entry.source.runtime), coverage: [entry],
        }) })),
      });
      return inputs.ok ? { ok: true, value: { ...inputs.value, startDirs: new Map<string, string>(), claudeProcesses: initialClaudeProcesses } } : inputs;
    },
  } });
  const board: PairedBoardDeps = { ...actor.deps, runner, readers };
  const writer = {
    runner, installations, own, projectDir: cwd,
    inspectCandidate(root: string) {
      const item = installations.find(i => i.candidate.root === root);
      return item ? { ok: true, value: item.candidate } as const : denied;
    },
  };
  const claims = (read: OwnershipDeps["read"]): OwnershipDeps => ({
    runner, own, holder, read, now: () => new Date().toISOString(),
    verifyWriter: verifyLease => verifyWriter({ ...writer, verifyLease }, generation),
  });
  let expected: Reservation | undefined;
  const cycle: Cycle = {
    runner, native: readers,
    select: (input, signal) => installedSelection(input, signal, board.catalogs?.()),
    host: input => installedWriterHost(input, board.catalogs?.()),
    async actor() { return { ok: true, value: { holder, common } }; },
    writer: (_, current, verifyLease) => verifyWriter({ ...writer, verifyLease }, current),
    async connect() {
      if (runtime !== "codex") return denied;
      return { ok: true, value: { close() {}, async request(method) {
        if (method === "thread/read") return { ok: true, value: { thread: {
          ...nativeThread(own.id, cwd).thread, status: { type: "active", activeFlags: [] },
        } } };
        if (method !== "thread/turns/list") return denied;
        const past = activity.codex === "turn" ? [] : [{ id: "turn", status: "completed" }];
        return { ok: true, value: { data: [{ id: activity.codex, status: "inProgress" }, ...past], nextCursor: null } };
      } } };
    },
    start: (input, _, bound) => runSharedCycle(input, {
      runner, sync: unexpected, edit: unexpected,
      async claude(request) {
        if (request.kind !== "managed") return denied;
        return { ok: true, value: { kind: "managed", request: { ...request.managed, cwd, runtime: "claude" } } };
      },
      async codex({ managed }) { return { ok: true, value: { ...managed, cwd, runtime: "codex" } }; },
      async enter({ operation }, active) {
        if (!active) return denied;
        const native = await active(cwd, runtime);
        if (!native.ok) return native;
        const result = await enterManaged(cwd, operation, {
          board: { ...writer, env: board.env, readClaudeInitiator: board.readClaudeInitiator,
            now: () => new Date(), refreshSessions: native.value.refreshSessions },
          claims: claims(native.value.read),
        });
        if (result.ok && result.value.kind === "ready") expected = result.value.expected;
        return result;
      },
    }, bound),
    async handoff(input, _, active) {
      if (!active) return denied;
      const native = await active(cwd, runtime);
      if (!native.ok) return native;
      return runSharedHandoff(input, {
        ...writer, ...claims(native.value.read),
        async cycle({ operation }, bound) {
          if (!bound || operation.action !== "handoff") return denied;
          const current = await bound(cwd, runtime);
          return current.ok ? managedEnd(cwd, operation, claims(current.value.read)) : current;
        },
      }, active);
    },
  };
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const path = phaseDocPath(target.spec, target.phase);
  const session = sessionDocPath(own);
  const ref = claimRef(target.spec, target.phase);
  const held = () => repo.git("ls-remote", "origin", ref);
  const record = () => origin("rev-parse", RECORD_REF);
  const grants: string[] = [];
  let claudeTurn = "first";
  const port: JoinedCyclePort = {
    read: actor.selection.read,
    async authorizeNote(scope) {
      grants.push(scope.recovery?.mode ?? "note");
      return { ok: true, value: true };
    },
    async authorize(scope) {
      if (scope.request.action === "handoff") grants.push("handoff");
      const completed = scope.priorTurn ? { completed: scope.priorTurn } : {};
      const turn = runtime === "codex" ? activity.codex : claudeTurn;
      return { ok: true, value: { scope, turn, restarted: true, approved: true, ...completed } };
    },
  };
  const base = { cwd, target, generation, revision, expectedOwn: own, shared: true } as const;
  const executionPath = actor.selection.executionPath;
  const args = runtime === "codex" ? ["--skill", executionPath, "--revision", revision, "--request", "execute alpha 1"]
    : ["execute", "alpha", "1"];
  const entry = await runInstalledCycle({ ...base, action: "execute", executionPath, args }, port, cycle);
  if (!entry.ok) throw Error(entry.reason);
  if (entry.value.kind !== "ready" || !expected) throw Error("missing joined entry");
  if (runtime === "codex") {
    activity.codex = "next";
    activity.selected = pair.handoff;
  } else claudeTurn = "second";
  const input: JoinedCycleRequest = { ...base, action: "publish", expected, receipt: entry.value.receipt, note,
    executionPath: actor.selection.executionPath, phaseVersion: origin("rev-parse", RECORD_REF + ":" + path) };
  const send = (change: Partial<JoinedCycleRequest> = {}) => runJoinedCycle({ ...input, ...change }, port, { board, cycle });
  return { send, input, port, origin, record, path, session, held, grants, activity, common, actor: actor.actor,
    board, selection: actor.selection, pack: entry.value.pack };
}

export function joinedCycleChecks(create: (prefix: string) => TestRepo, isolated: Runner, git: AsyncRunner) {
  describe.each(["codex", "lost", "claude"])("installed joined cycle %s", scenario => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("joined-cycle-"); });
    afterAll(() => repo.cleanup());
    test("proves the published actor and registration before release and never duplicates an interrupted note", async () => {
      const pair = pairedFixture(repo, isolated);
      const fixture: typeof setup = scenario === "claude"
        ? (await import(join(pair.claudeRoot, "skills/spec/tools/tests/joined-cycle.ts"))).setup : setup;
      const f = await fixture(repo, isolated, cannedGh(git, [[["gh"], { stdout: "[]" }]]), pair,
        scenario === "claude" ? "claude" : "codex");
      const { activity, input, origin, record, held, send, session, path } = f;
      const initial = record();
      const mirror = join(repo.dir, claimPath);
      const bytes = readFileSync(mirror, "utf8");
      const claim = held();
      const sends = activity.sends;
      const authorize = f.port.authorize;
      const seen: string[] = [];
      f.port.authorize = async (scope, signal) => {
        if (scope.request.action !== "handoff" || scope.request.plan.kind !== "joined") return denied;
        const tip = record();
        expect(scope.request.plan.recordHead).toBe(tip);
        expect(scope.request.receipt).toEqual(input.receipt);
        expect(origin("rev-parse", tip + "^")).toBe(initial);
        expect(JSON.parse(origin("show", tip + ":" + path))).toMatchObject({ handoff: { note, actor: f.actor } });
        expect(JSON.parse(origin("show", tip + ":" + session))).toMatchObject(f.actor);
        expect(held()).toBe(claim);
        seen.push(tip);
        return authorize(scope, signal);
      };
      if (scenario === "lost") {
        activity.loseReply = true;
        expect((await send()).ok).toBeFalse();
        expect(held()).toBe(claim);
        expect(readFileSync(mirror, "utf8")).toBe(bytes);
        expect(seen).toEqual([]);
        expect(listOutbox(outboxDir(f.common))).toHaveLength(1);
        expect((await send()).ok).toBeFalse();
        expect(activity.sends).toBe(sends + 1);
        activity.codex = "reconnected";
      } else {
        expect((await send({ receipt: { ...input.receipt, nonce: "other" } })).ok).toBeFalse();
        expect(f.grants).toEqual([]);
        expect(activity.sends).toBe(sends);
      }
      const result = await send(scenario === "lost" ? { action: "reconcile" } : {});
      if (!result.ok) throw Error(result.reason);
      expect(seen).toEqual([result.recordHead]);
      expect(f.grants).toEqual(scenario === "lost" ? ["note", "reconcile", "handoff"] : ["note", "handoff"]);
      expect(held()).toBe("");
      expect(existsSync(mirror)).toBeFalse();
      expect(origin("rev-parse", record() + "^")).toBe(result.recordHead);
      expect(origin("ls-tree", RECORD_REF, "--", session)).toBe("");
      expect(listOutbox(outboxDir(f.common))).toHaveLength(0);
      expect(activity.sends).toBe(sends + 2);
      expect((await send()).ok).toBeFalse();
      expect(activity.sends).toBe(sends + 2);
    }, 120_000);
  });
}
