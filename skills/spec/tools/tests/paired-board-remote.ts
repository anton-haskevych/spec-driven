import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { manageClaim } from "../claims/managed";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { installedWriterHost, type InstalledSelection, type InstalledSelectionDeps } from "../runtime/codex/installed-selection";
import { recoverPairedBoard, runPairedBoard, type BoardScope, type PairedBoardDeps } from "../runtime/codex/paired-board";
import type { RecoveryMode } from "../runtime/codex/paired-board-recovery";
import { managedWriterPort } from "../runtime/codex/writer-project";
import { sessionKey } from "../runtime/identity";
import type { RuntimeId, SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { claimDeps, preview, releaseOf, take, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";

const holder = { host: hostname(), user: "spec-tests" };

export function pairedFixture(repo: TestRepo, isolatedRunner: Runner, idForSession = "namesake") {
  const refs = {
    claude: { source: CLAUDE_CODE_SOURCE, id: idForSession },
    codex: { source: LOCAL_CODEX, id: idForSession },
  };
  const cwd = realpathSync(repo.dir);
  const common = join(cwd, ".git");
  const claudeRoot = join(realpathSync(repo.root), "claude-package");
  const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
  copyCandidateFiles(claudeRoot);
  const candidate = inspectCandidate(codexRoot);
  if (!candidate.ok) throw Error(candidate.reason);
  const { version, revision } = candidate.value;
  const installations = Object.values(refs).map(({ source }) => ({
    source, candidate: { root: source.runtime === "claude" ? claudeRoot : codexRoot, version, revision },
  }));
  const marketplace = "spec-driven-marketplace";
  const id = "spec-driven@" + marketplace;
  const listing = { id, version, installPath: claudeRoot, scope: "user", enabled: true };
  const plugin = { id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: version };
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codexRoot, "skills/spec/SKILL.md") };
  const handoff = { ...skill, name: "spec-driven:spec-handoff", path: join(codexRoot, "skills/spec-handoff/SKILL.md") };
  const update = { ...skill, name: "spec-driven:spec-update", path: join(codexRoot, "skills/spec-update/SKILL.md") };
  const overseer = { ...skill, name: "spec-driven:spec-oversee-crew", path: join(codexRoot, "skills/spec-oversee-crew/SKILL.md") };
  const catalogs: InstalledSelectionDeps = {
    claude: asyncStubRunner([[["claude", "plugin", "list", "--json"], { stdout: JSON.stringify([listing]) }]]),
    codex: { source: LOCAL_CODEX, async request(method) {
      return { ok: true, value: method === "plugin/installed"
        ? { marketplaces: [{ name: marketplace, plugins: [plugin] }], marketplaceLoadErrors: [] }
        : { data: [{ cwd, errors: [], skills: [skill, handoff, update, overseer] }] } };
    } },
  };
  const snapshot: SessionSnapshot = {
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
    sessions: Object.values(refs).map(ref => runtimeSession(ref, { cwd, status: "busy" })),
  };
  const claudeProcesses = new Map([[sessionKey(refs.claude), { pid: 12, procStart: "now" }]]);
  const workspace = { snapshot, claudeProcesses, startDirs: new Map<string, string>() };
  const generation = crypto.randomUUID();
  const activity = { claude: "init", codex: "turn", loseReply: false, offline: false, sends: 0, selected: skill, user: holder.user };
  const runner: Runner = { run(argv, options) {
    if (argv[1] === "push" && argv.at(-1)?.endsWith(":" + RECORD_REF)) {
      activity.sends++;
      if (activity.offline) return { code: 1, stdout: "", stderr: "unreachable" };
    }
    const result = isolatedRunner.run(argv, { ...options, env: { ...options?.env, GIT_AUTHOR_NAME: activity.user } });
    if (activity.loseReply && argv[1] === "push" && argv.at(-1)?.endsWith(":" + RECORD_REF) && result.code === 0) {
      activity.loseReply = false;
      return { code: 1, stdout: "", stderr: "connection lost" };
    }
    return result;
  } };

  function writer(runtime: RuntimeId) {
    const own = refs[runtime];
    const claims = { ...claimDeps(cwd, runner, true, own), holder };
    const read = claims.read;
    claims.read = async () => {
      const board = await read();
      return board.ok ? { ok: true, value: { ...board.value, snapshot } } : board;
    };
    const readers: PairedBoardDeps["readers"] = async () => ({ ok: true, value: {
      own, holder, common, initial: snapshot, initialStartDirs: workspace.startDirs, initialClaudeProcesses: claudeProcesses,
      async refreshSessions() { return { ok: true, value: snapshot }; },
      async refreshWorkspace() { return { ok: true, value: workspace }; },
      async read() {
        const board = await claims.read();
        return board.ok ? { ok: true, value: { ...board.value, ...workspace } } : board;
      },
    } });
    const selection: InstalledSelection = {
      cwd, get executionPath() { return runtime === "codex" ? activity.selected.path : claudeRoot; }, revision, expectedOwn: own,
      async read(dir, source) {
        const ref = refs[source.runtime];
        if (!snapshot.sessions.some(row => sessionKey(row.ref) === sessionKey(ref)))
          return { ok: true, value: { source, cwd, state: "complete", sessions: [] } };
        const assetsAtLoad = { version, revision, root: source.runtime === "claude" ? claudeRoot : codexRoot };
        const receipt = { ref, cwd: dir, assetsAtLoad };
        const init = { type: "system", subtype: "init", session_id: ref.id, cwd, uuid: activity.claude,
          plugins: [{ source: id, name: "spec-driven", path: claudeRoot, version }] };
        const turn = { id: activity.codex, status: "inProgress" };
        const params = { threadId: ref.id, input: [{ type: "skill", name: activity.selected.name, path: activity.selected.path }] };
        return { ok: true, value: { source, cwd, state: "complete", sessions: [source.runtime === "claude"
          ? { ref, cwd, active: { kind: "claude-init", uuid: init.uuid }, receipts: [{ ...receipt, kind: "claude-init", init }] }
          : { ref, cwd, active: { kind: "codex-skill", turn }, receipts: [{ ...receipt, kind: "codex-skill", params, result: { turn } }] }],
        } };
      },
    };
    const deps: PairedBoardDeps = {
      runner, readers, env: runtime === "claude" ? { CLAUDE_CODE_SESSION_ID: own.id } : { CODEX_THREAD_ID: own.id },
      readClaudeInitiator: () => ({ ok: true, value: { binding: own } }),
      catalogs: () => ({ ...catalogs, ...managedWriterPort(installedWriterHost(selection, catalogs), { runner, sessions: readers }) }),
    };
    return { selection, deps, claims, own };
  }

  async function caller(runtime: RuntimeId) {
    const { selection, deps, claims, own } = writer(runtime);
    const pair: { runPairedBoard: typeof runPairedBoard; recoverPairedBoard: typeof recoverPairedBoard } = runtime === "codex"
      ? { runPairedBoard, recoverPairedBoard } : await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-board.ts"));
    expect(await manageClaim(cwd, take, claims)).toEqual({ ok: true, value: "taken" });
    const expected = await preview(cwd, claims);
    const base = { ...target, expected, generation };
    const approved: BoardScope[] = [];
    const send = (op: BoardScope["operation"], grant = true, onApprove?: () => void) => pair.runPairedBoard(selection, op, async scope => {
      approved.push(scope);
      onApprove?.();
      return grant ? { ok: true, value: true } : { ok: false, reason: "denied" };
    }, deps);
    const recover = (op: BoardScope["operation"], mode: RecoveryMode, grant = true) =>
      pair.recoverPairedBoard(selection, op, mode, async scope => {
        approved.push(scope);
        return grant ? { ok: true, value: true } : { ok: false, reason: "denied" };
      }, deps);
    return { send, recover, base, approved, selection, deps, actor: { ref: own, host: holder.host },
      release: () => manageClaim(cwd, releaseOf(expected), claims) };
  }
  return { cwd, common, claudeRoot, codexRoot, revision, installations, generation, caller, activity, handoff, update, refs, writer, overseer, snapshot, claudeProcesses };
}

export async function pairedBoardChecks(repo: TestRepo, isolatedRunner: Runner) {
  const { cwd, common, claudeRoot, codexRoot, revision, installations, generation, caller, activity, handoff, update, refs } = pairedFixture(repo, isolatedRunner);
  const port = gitRecordPort(gitAt(cwd, isolatedRunner));
  if (!port) throw Error("missing origin");
  const upgraded = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(target.spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  expect(upgraded.kind).toBe("landed");
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const path = phaseDocPath(target.spec, target.phase);
  const version = () => origin("rev-parse", RECORD_REF + ":" + path);
  const doc = (file = path): unknown => JSON.parse(origin("show", RECORD_REF + ":" + file));
  const claude = await caller("claude");
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
    schemaVersion: 1, generation, installations, originKey: claude.base.expected.originKey,
  }));
  const note = { ...claude.base, action: "note", note: "Continue here", phaseVersion: version() } as const;
  expect((await claude.send(note, false)).ok).toBeFalse();
  expect(claude.approved).toEqual([{ cwd, common, holder, claudeRoot, codexRoot, revision, operation: note,
    runtime: "claude", own: refs.claude, executionPath: claudeRoot, selectionId: activity.claude }]);
  expect((await claude.send({ ...note, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect((await claude.send(note, true, () => { activity.claude = "resumed"; })).ok).toBeFalse();
  expect(version()).toBe(note.phaseVersion);
  expect(await claude.send(note)).toMatchObject({ ok: true, attemptedBy: claude.actor, value: { kind: "landed" } });
  expect(doc()).toMatchObject({ handoff: { note: note.note, actor: claude.actor } });
  expect(doc(sessionDocPath(refs.claude))).toMatchObject(claude.actor);
  expect(await claude.release()).toMatchObject({ ok: true, value: "released" });

  const codex = await caller("codex");
  const tick = { ...codex.base, action: "tick", phaseVersion: version(), task: "1.1" } as const;
  expect((await claude.send({ ...note, phaseVersion: version(), note: "late" })).ok).toBeFalse();
  activity.selected = handoff;
  expect((await codex.send(tick)).ok).toBeFalse();
  activity.selected = update;
  expect((await codex.send({ ...note, ...codex.base, phaseVersion: version() })).ok).toBeFalse();
  expect(codex.approved).toBeEmpty();
  expect((await codex.send(tick, true, () => { activity.codex = "new-turn"; })).ok).toBeFalse();
  expect(version()).toBe(tick.phaseVersion);
  activity.loseReply = true;
  expect(await codex.send(tick)).toMatchObject({ ok: false, attemptedBy: codex.actor, reason: expect.stringContaining("unconfirmed") });
  expect(activity.loseReply).toBeFalse();
  const tip = origin("rev-parse", RECORD_REF);
  const sent = activity.sends;
  expect(listOutbox(outboxDir(common), [LOCAL_CODEX])).toMatchObject([{ actor: codex.actor, attempt: { commit: tip } }]);
  expect((await claude.recover(tick, "retry")).ok).toBeFalse();
  activity.codex = "reconnect";
  expect(await codex.recover(tick, "retry")).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "unchanged" } });
  expect(codex.approved.at(-1)).toMatchObject({ selectionId: "reconnect", recovery: { mode: "retry", attempt: { commit: tip } } });
  expect(activity.sends).toBe(sent);
  expect(origin("rev-parse", RECORD_REF)).toBe(tip);
  expect(listOutbox(outboxDir(common))).toBeEmpty();
  expect(doc(sessionDocPath(refs.codex))).toMatchObject(codex.actor);
  expect(doc()).toMatchObject({ handoff: { actor: claude.actor }, tasks: [{ doneBySession: codex.actor }, { done: false }] });
  expect(await codex.send({ ...tick, task: "1.2", phaseVersion: version() })).toMatchObject({
    ok: true, attemptedBy: codex.actor, value: { kind: "landed" },
  });
  expect(doc()).toMatchObject({ handoff: { actor: claude.actor }, tasks: [{ doneBySession: codex.actor }, { doneBySession: codex.actor }] });
}
