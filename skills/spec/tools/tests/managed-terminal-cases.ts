import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchManagedTerminal, type ManagedTerminal } from "../launch/managed-terminal";
import { pendingInteractiveLaunches, verifyNoPendingLaunch } from "../launch/managed-terminal-state";
import { reconcileInteractiveLaunch, type TerminalReader } from "../launch/terminal-reconcile";
import { inspectCandidate } from "../runtime/codex/candidate";
import { sessionKey } from "../runtime/identity";
import type { SourceRef } from "../runtime/sessions";
import { managedPlace, managedPrune } from "../trees/managed-effects";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import type { VerifyLease } from "../workspaces/coordination";
import { claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

type Fixture = () => { project: string; target: ManagedTarget; workspace: ManagedTreeDeps };
type Open = ManagedTerminal["open"];

function setup(fixture: Fixture, source: SourceRef = codexSource) {
  const { project, workspace, target } = fixture();
  const installed = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!installed.ok) throw Error(installed.reason);
  const { root, revision } = installed.value;
  const installation = { source, candidate: installed.value };
  const input = { args: ["execute", "alpha", "phase-1"], source, cwd: target.path, root, revision, commit: target.head };
  const read = workspace.read;
  const refresh = workspace.refreshSessions;
  workspace.sources = [codexSource, claudeSource];
  const coverage = () => workspace.sources.map(source => ({ source, state: "complete" as const }));
  workspace.read = async () => {
    const result = await read();
    if (result.ok) result.value.snapshot = { ...result.value.snapshot, coverage: coverage() };
    return result;
  };
  workspace.refreshSessions = async () => {
    const result = await refresh();
    if (result.ok) result.value.snapshot = { ...result.value.snapshot, coverage: coverage() };
    return result;
  };
  const calls: Parameters<Open>[0][] = [];
  const launch = (open: Open) => launchManagedTerminal(project, input, target, {
    workspace, installation, terminal: { source, env: { TMUX: "1" }, open(request, verify) {
      calls.push(request);
      return open(request, verify);
    } },
  });
  const state = join(project, ".git/spec-board");
  return { launch, input, calls, target, installation, project, workspace, state,
    lock: join(state, "workspace.lock"), dir: join(state, "interactive") };
}

const acknowledge: Open = async ({ id, plan }) => ({ ok: true, value: { id, kind: "acknowledged", target: plan.target } });

export function managedTerminalCases(fixture: Fixture) {
  for (const source of [codexSource, claudeSource]) {
    test(source.runtime + " receives the normalized request under the lease, with only an acknowledgement returned", async () => {
      const { launch, calls, target, lock, dir } = setup(fixture, source);
      let held: VerifyLease | undefined;
      let pending: string | undefined;
      const outcome = await launch(async (request, verify) => {
        if (existsSync(lock) && verify().ok) held = verify;
        pending = readFileSync(join(dir, readdirSync(dir)[0]!), "utf8");
        return acknowledge(request, verify);
      });
      const sent = calls[0]!;
      expect(outcome).toEqual({ ok: true, value: { id: sent.id, kind: "acknowledged", target: sent.plan.target } });
      expect(held?.().ok).toBeFalse();
      expect(existsSync(lock)).toBeFalse();
      expect(JSON.parse(pending!)).toEqual({ schemaVersion: 1, id: sent.id, target: sent.plan.target });
      expect(sent.plan.target).toMatchObject({ mode: "execute", phase: "1", cwd: target.path, installation: { source } });
      if (source.runtime === "codex") {
        expect(sent.plan).toMatchObject({ kind: "thread-plan", start: { cwd: target.path }, name: "alpha execute 1" });
      } else {
        expect(sent.plan).toMatchObject({ kind: "terminal-plan", terminal: { argv: ["tmux", "new-window", "-d", "-n",
          "alpha execute 1", "-c", target.path, "claude -n 'alpha execute 1' '/spec-driven:spec execute alpha 1'"] } });
      }
      expect(calls).toHaveLength(1);
    });
  }

  test("a lost response holds the checkout across a fresh invocation and another host", async () => {
    const { launch, calls } = setup(fixture);
    const lost = await launch(async () => { throw Error("timed out"); });
    expect(lost).toMatchObject({ ok: false, kind: "outcome-unknown", id: calls[0]!.id });
    const next = setup(fixture, claudeSource);
    next.input.args[0] = "resume";
    const repeated = await next.launch(acknowledge);
    expect(repeated.ok).toBeFalse();
    if (!repeated.ok) expect(repeated.reason).toContain("pending");
    expect(next.calls).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  test("an unresolved interactive start prevents placement and cleanup of the target", async () => {
    const { launch, target, project, workspace } = setup(fixture);
    expect((await launch(acknowledge)).ok).toBeTrue();
    const reuse = await managedPlace(project, { ...target, action: "reuse" }, workspace);
    const prune = await managedPrune(project, { ...target, evidence: "merged" }, workspace);
    expect(existsSync(target.path)).toBeTrue();
    for (const result of [reuse, prune]) {
      expect(result.ok).toBeFalse();
      if (!result.ok) expect(result.reason).toContain("pending");
    }
  });

  interruptedLaunches(fixture);
  recoveredLaunches(fixture);
}

function recoveredLaunches(fixture: Fixture) {
  for (const source of [codexSource, claudeSource]) {
    test(source.runtime + " recovers a lost acknowledgement after restart and keeps the guard until verified close", async () => {
      const { launch, calls, state, target } = setup(fixture, source);
      expect(await launch(async () => { throw Error("reply lost"); })).toMatchObject({ kind: "outcome-unknown" });
      const pending = pendingInteractiveLaunches(state);
      if (!pending.ok) throw Error(pending.reason);
      const { id, target: requested } = pending.value[0]!;
      const { workspace, project, lock } = setup(fixture, source);
      const root = { ref: { source, id: "fresh" }, firstTurn: "first" };
      let closed = false;
      const reads: string[] = [];
      const terminal: TerminalReader = { source, async read(key) {
        if (existsSync(lock)) reads.push(key);
        return { ok: true, value: [{ kind: "fresh-root", root, state: closed ? "closed" : "live", id, target: requested }] };
      } };
      const refresh = workspace.refreshSessions;
      workspace.refreshSessions = async () => {
        const observed = await refresh();
        if (!observed.ok) return observed;
        const { snapshot, startDirs } = observed.value;
        const successor = runtimeSession(root.ref, { cwd: target.path, status: "busy" });
        const sessions = closed ? snapshot.sessions : [...snapshot.sessions, successor];
        return { ok: true, value: { snapshot: { ...snapshot, sessions },
          startDirs: new Map(startDirs).set(sessionKey(root.ref), target.path) } };
      };
      const reconcile = () => reconcileInteractiveLaunch(project, { id, target: requested }, { workspace, terminal });
      expect(await reconcile()).toEqual({ ok: true, value: { kind: "observed", root, status: "busy" } });
      expect(pendingInteractiveLaunches(state)).toEqual({ ok: true, value: [{ ...pending.value[0]!, observed: root }] });
      expect(verifyNoPendingLaunch(state, target).ok).toBeFalse();
      closed = true;
      expect(await reconcile()).toEqual({ ok: true, value: { kind: "closed", root } });
      expect(verifyNoPendingLaunch(state, target).ok).toBeTrue();
      expect((await reconcile()).ok).toBeFalse();
      expect(reads).toEqual([id, id]);
      expect(calls).toHaveLength(1);
    });
  }
}

function interruptedLaunches(fixture: Fixture) {
  test("a displaced lease after opening leaves the successor intact and preserves an unknown outcome", async () => {
    const { launch, lock, calls } = setup(fixture);
    const outcome = await launch(async (request, verify) => {
      writeFileSync(lock, "successor");
      return acknowledge(request, verify);
    });
    expect(outcome).toMatchObject({ ok: false, kind: "outcome-unknown", id: calls[0]!.id });
    expect(readFileSync(lock, "utf8")).toBe("successor");
  });

  test("an acknowledgement for another request or directory cannot be accepted", async () => {
    const { launch, calls } = setup(fixture);
    const outcome = await launch(async (request, verify) => {
      request.plan.target.phase = "2";
      request.plan.target.cwd = "/other";
      return acknowledge(request, verify);
    });
    expect(outcome).toMatchObject({ ok: false, kind: "outcome-unknown", target: { phase: "1" } });
    expect(calls).toHaveLength(1);
  });

  test("an unverified package or mismatched daemon never reaches a terminal", async () => {
    const { input, launch, calls, dir, installation } = setup(fixture);
    input.source = otherCodexSource;
    expect((await launch(acknowledge)).ok).toBeFalse();
    input.source = codexSource;
    installation.candidate.version = "2.0.0";
    expect(await launch(acknowledge)).toEqual({ ok: false, reason: "launch installation changed" });
    expect(calls).toHaveLength(0);
    expect(existsSync(dir)).toBeFalse();
  });
}
