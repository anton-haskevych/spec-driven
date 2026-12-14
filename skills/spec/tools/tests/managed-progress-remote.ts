import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { manageClaim, type ManagedClaimDeps } from "../claims/managed";
import { claimRef } from "../claims/remote-payload";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { writeManagedCompletion, type ConfirmDeployment } from "../commands/managed-completion";
import { managedHandoff, type HandoffDeps, type HandoffRequest } from "../commands/managed-handoff";
import { phaseCommand } from "../commands/phase";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { readPlans } from "../plan/read-plans";
import { mergePatch, serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { SessionRef } from "../runtime/sessions";
import { verifyWriter } from "../runtime/writer-contract";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimDeps, preview, take, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { claimant } from "./runtime-claim-factories";
import { routeGh, stubRunner } from "./stub-runner";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
const claude = legacyClaudeRef(claimant.id);
const sources = [claude.source, claimant.source];
const holder = { host: hostname(), user: "spec-tests" };
const path = phaseDocPath(target.spec, target.phase);

function readers(repo: TestRepo, runner: Runner, own: SessionRef): ManagedClaimDeps {
  const deps = claimDeps(realpathSync(repo.dir), runner, true, own);
  return { ...deps, holder, async read() {
    const observed = await deps.read();
    if (!observed.ok) return observed;
    const { snapshot, worktrees } = observed.value;
    snapshot.coverage = sources.map((source) => ({ source, state: "complete" }));
    observed.value.worktrees = worktrees.map((tree) => ({
      ...tree, head: repo.git("rev-parse", "HEAD"), branch: repo.git("branch", "--show-current"),
    }));
    return observed;
  } };
}

async function prepare(repo: TestRepo, runner: Runner, own: SessionRef) {
  const claims = readers(repo, runner, own);
  const generation = crypto.randomUUID();
  const installations = sources.map((source) => ({
    source, candidate: source.runtime === own.source.runtime ? candidate : { ...candidate, root: "/other" },
  }));
  const dir = realpathSync(repo.dir);
  const port = gitRecordPort(gitAt(dir, claims.runner));
  if (!port) throw Error("missing record port");
  const upgraded = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(target.spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  expect(upgraded.kind).toBe("landed");
  expect(await manageClaim(dir, take, claims)).toEqual({ ok: true, value: "taken" });
  const expected = await preview(dir, claims);
  const { originKey } = expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const base = { ...target, generation, expected };
  const deps: ManagedBoardDeps = {
    runner, holder, own, installations,
    env: own.source.runtime === "claude" ? { CLAUDE_CODE_SESSION_ID: own.id } : { CODEX_THREAD_ID: own.id },
    readClaudeInitiator: () => ({ ok: true, value: { binding: own } }),
    read: claims.read, now: () => new Date("2026-12-11T12:00:00Z"),
    inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    async refreshSessions() {
      const result = await claims.read();
      return result.ok ? { ok: true, value: result.value.snapshot } : result;
    },
  };
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const version = () => origin("rev-parse", RECORD_REF + ":" + path);
  const phase = (): unknown => JSON.parse(origin("show", RECORD_REF + ":" + path));
  const note = { ...base, action: "note", note: "Continue here", phaseVersion: version() } as const;
  expect(await managedBoard(dir, note, deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(phase()).toMatchObject({ handoff: { actor: { ref: own, host: holder.host }, note: note.note } });
  const tick = { ...base, action: "tick", task: "1.1", phaseVersion: version() } as const;
  return { base, deps, dir, claims, origin, phase, version, note, tick, port };
}

export async function progressChecks(repo: TestRepo, runner: Runner) {
  const own = claude;
  const setup = await prepare(repo, runner, own);
  const { dir, deps, note, tick, version, phase, origin } = setup;
  repo.commitAll("unpublished");
  expect(await managedBoard(dir, tick, deps)).toMatchObject({ ok: false, reason: "publish the exact code commit before ticking" });
  expect(version()).toBe(tick.phaseVersion);
  repo.git("push", "-q", "origin", "main");
  expect(await managedBoard(dir, tick, deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(phase()).toMatchObject({ tasks: [{ doneBySession: { ref: own, host: holder.host }, evidence: repo.git("rev-parse", "HEAD") + " on origin/main" }] });
  await completionChecks(repo, setup);
  const clear = { ...note, phaseVersion: version(), note: null };
  origin("update-ref", "-d", claimRef(target.spec, target.phase));
  expect((await managedBoard(dir, clear, deps)).ok).toBeFalse();
  expect(version()).toBe(clear.phaseVersion);
}

async function completionChecks(repo: TestRepo, setup: Awaited<ReturnType<typeof prepare>>) {
  const { dir, deps, claims, phase, version, base, origin } = setup;
  if (!base.expected.remote) throw Error("missing origin claim");
  const { runner, own } = deps;
  const read: ManagedClaimDeps["read"] = async () => {
    const current = await claims.read();
    if (current.ok) current.value.plans = readPlans(gitAt(dir, runner), { fetch: true, now: deps.now() });
    return current;
  };
  const recordHead = origin("rev-parse", RECORD_REF);
  const pinned = { ...base, recordHead, phaseVersion: version() };
  const run = (deploy: boolean) => withWorkspaceLease(dir, runner, async (verifyLease) => {
    const boardSession = { own, sources, verifyLease: () => verifyWriter({ ...deps, projectDir: dir, verifyLease }, base.generation) };
    const confirmDeployment: ConfirmDeployment = (scope) => ({ ok: true, value: { scope, kind: "user-confirmed", by: "Reviewer" } });
    const action = deploy ? { action: "deployed", day: "2026-12-10" } as const : { action: "verify-phase" } as const;
    return writeManagedCompletion(dir, { ...pinned, ...action }, { ...deps, boardSession, read, confirmDeployment });
  });
  repo.commitAll("after the last tick");
  expect((await run(false)).ok).toBeFalse();
  repo.git("push", "-q", "origin", "main");
  expect(await run(false)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(origin("rev-parse", RECORD_REF)).toBe(recordHead);
  expect(await run(true)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(phase()).toMatchObject({ deployed: "2026-12-10", tasks: [{ doneBySession: { ref: own, host: holder.host } }] });
  expect(origin("rev-parse", "refs/heads/main")).toBe(repo.git("rev-parse", "HEAD"));
  expect(origin("rev-parse", claimRef(target.spec, target.phase))).toBe(base.expected.remote.sha);
}

export async function progressHandoffChecks(repo: TestRepo, isolated: Runner) {
  const branch = "feat/alpha";
  const gh = stubRunner([[["gh", "pr", "view", branch], { code: 1, stderr: "no pull requests found" }]]);
  const runner = routeGh(gh, isolated);
  repo.git("checkout", "-q", "-b", branch);
  repo.write("src/alpha.ts", "change\n");
  repo.commitAll("code");
  repo.git("push", "-q", "origin", branch);
  const head = repo.git("rev-parse", "HEAD");
  const { dir, deps, note, tick, version, phase, origin, claims, base, port } = await prepare(repo, runner, claimant);
  const { generation, expected } = base;
  if (!expected.remote) throw Error("missing origin claim");
  const later = { ...deps, now: () => new Date("2026-12-11T12:00:02Z") };
  const close: HandoffDeps = {
    ...claims,
    now: () => later.now().toISOString(),
    verifyWriter: (verifyLease) => verifyWriter({ ...deps, projectDir: dir, verifyLease }, generation),
    async endSession() {
      const result = await managedBoard(dir, { action: "end", generation }, later);
      return result.ok ? { ok: true, value: true } : result;
    },
  };
  const request = (text: string): HandoffRequest => ({
    ...target, expected, docs: "main", defaultBranch: "main", head, note: text,
    plan: { kind: "joined", recordHead: origin("rev-parse", RECORD_REF) },
  });
  const actor = { ref: claimant, host: holder.host };
  expect(await managedBoard(dir, tick, deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  const tasks = [{ doneBySession: actor, evidence: head + " on origin/" + branch }, { id: "1.2", done: false }];
  expect(phase()).toMatchObject({ handoff: { actor }, tasks });
  const initial = request(note.note);
  const author = legacyClaudeRef("other");
  const text = "Offline edit";
  repo.write(".git/note.md", text);
  repo.git("remote", "set-url", "origin", join(repo.root, "offline.git"));
  const offline = await phaseCommand(dir, ["note", target.spec, target.phase, "--file", join(dir, ".git/note.md")], undefined, {
    runner, env: { CLAUDE_CODE_SESSION_ID: author.id }, now: () => new Date("2026-12-11T12:00:01Z"),
  });
  repo.git("remote", "set-url", "origin", repo.origin);
  expect(offline).toEndWith("1 change not shared yet");
  const queue = outboxDir(join(dir, ".git"));
  const original = { ref: author, host: holder.host };
  expect(listOutbox(queue, sources)).toMatchObject([{ actor: original }]);
  expect(await managedHandoff(dir, initial, close)).toMatchObject({ ok: false, reason: expect.stringContaining("queued") });
  expect(await managedBoard(dir, { action: "sync", generation }, deps)).toMatchObject({ ok: true, value: { kind: "synced" } });
  expect(listOutbox(queue, sources)).toEqual([]);
  expect(phase()).toMatchObject({ tasks, handoff: { note: text, by: author.id, actor: original } });
  expect((await managedHandoff(dir, initial, close)).ok).toBeFalse();

  const replace = (doc: unknown) => {
    const tip = port.fetchTip();
    if (tip.kind !== "at") throw Error("missing record");
    const commit = port.commit(tip, [{ path, text: serializeDoc(doc) }], "external note");
    if (!commit.ok) throw Error(commit.reason);
    expect(port.push(commit.value, tip).kind).toBe("pushed");
  };
  const saved = phase();
  replace(mergePatch(saved, { handoff: { actor } }));
  expect(await managedHandoff(dir, request(text), close)).toMatchObject({ ok: false, reason: expect.stringContaining("incomplete") });
  expect(origin("rev-parse", claimRef(target.spec, target.phase))).toBe(expected.remote.sha);
  const registration = () => origin("ls-tree", RECORD_REF, "--", sessionDocPath(claimant));
  expect(registration()).not.toBe("");
  replace(saved);
  const recovery = { ...note, phaseVersion: version(), note: "Resume after review" };
  expect(await managedBoard(dir, recovery, later)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(await managedHandoff(dir, request(recovery.note), close)).toMatchObject({ ok: true, value: { kind: "unopened" } });
  expect(registration()).toBe("");
  expect(phase()).toMatchObject({ tasks, handoff: { actor, by: claimant.id, note: recovery.note } });
}
