import { lstatSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import type { ManagedBoardDeps } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import { gitAt, stateDirIn } from "../../core/git";
import { systemRunner } from "../../core/run";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { inspectCandidate } from "../codex/candidate";
import { managedReaders } from "../codex/managed";
import { installedPair } from "../codex/ownership-entry";
import type { bindBoardWriter } from "../codex/paired-board-writer";
import { sameSession, sessionKey } from "../identity";
import { readWriterGeneration } from "../writer-contract";
import { captureActiveClaude } from "./active-capture";
import { activeHandoffCatalog } from "./active-handoff-readers";
import { managedClaude } from "./managed";
import { observePlanScope } from "./active-plan-scope";
import type { ClaudePairedDeps } from "./paired-entry";

type Check = "open" | "current" | "refresh-sessions" | "initiator";
type Stage = Extract<Awaited<ReturnType<typeof observePlanScope>>, string>
  | "capture" | "codex-catalog" | "native" | "pair" | "checkout" | "generation" | "workspace"
  | "spent" | "grant-before" | "grant-after" | "ancestry" | "process";
export type PlanWriterRefusal = { check: Check; stage: Stage };
export type ReportWriterRefusal = (failure: PlanWriterRefusal) => void;

type Writer = Pick<Extract<Awaited<ReturnType<typeof bindBoardWriter>>, { ok: true }>, "ok" | "scope" | "git" | "bound">;
const stale = { ok: false, reason: "Claude plan writer changed. Refresh the preview." } as const;

function instance(path: string, floor = false) {
  const info = lstatSync(path, { bigint: true });
  if (realpathSync(path) !== path || (floor ? !info.isFile() || info.nlink !== 1n : !info.isDirectory())) throw Error("changed scope");
  return [info.dev, info.ino, info.birthtimeNs, ...(floor ? [info.ctimeNs] : [])].map(String);
}

export async function activePlanWriter(deps?: ClaudePairedDeps, report?: ReportWriterRefusal) {
  const fail = (check: Check, stage: Stage) => { report?.({ check, stage }); return undefined; };
  const active = await captureActiveClaude(AbortSignal.timeout(5_000), deps?.capture);
  if (!active.ok) return fail("open", "capture");
  const { receipt: caller, refresh } = active.value;
  const { cwd, common, gitDir, ref: own, selectionId, assetsAtEntry: { root, revision } } = caller;
  const host = await activeHandoffCatalog(caller, deps);
  if (!host) return fail("open", "codex-catalog");
  const native = await managedReaders(cwd, "claude", deps?.managed);
  if (!native.ok || native.value.common !== common || !sameSession(native.value.own, own)) return fail("open", "native");
  const { holder, initial, initialClaudeProcesses, initialStartDirs } = native.value;
  const roots = { cwd, runtime: "claude", claudeRoot: root, codexRoot: host.codex.root, revision } as const;
  const pair = installedPair(roots);
  if (!pair.ok) return fail("open", "pair");
  const runner = systemRunner;
  const git = gitAt(cwd, runner);
  const origin = claimOriginKey(git);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!origin.ok || !origin.value || !head.ok || !fullCommit(head.value) || !branch.ok || !branch.value) return fail("open", "checkout");
  const floor = stateDirIn(common, "writer-floor.json");
  const instances = () => {
    try { return [instance(cwd), instance(common), instance(gitDir), instance(root), instance(host.codex.root), instance(floor, true)]; }
    catch { return; }
  };
  const pin = { originKey: origin.value, head: head.value, branch: branch.value, instances: instances(), codex: host.codex };
  if (!pin.instances) return fail("open", "checkout");
  const stable = () => isDeepStrictEqual(instances(), pin.instances) && isDeepStrictEqual(origin, claimOriginKey(git))
    && isDeepStrictEqual(head, git.out(["rev-parse", "--verify", "HEAD"])) && isDeepStrictEqual(branch, git.out(["symbolic-ref", "-q", "HEAD"]));
  const generation = await withWorkspaceLease(cwd, runner, async verifyLease =>
    readWriterGeneration({ projectDir: cwd, runner, own, installations: pair.value, inspectCandidate, verifyLease }));
  if (!generation.ok) return fail("open", "generation");
  if (!stable()) return fail("open", "checkout");
  const baseline = await observePlanScope(git, caller, native.value, {
    snapshot: initial, startDirs: initialStartDirs, claudeProcesses: initialClaudeProcesses,
  });
  if (typeof baseline === "string") return fail("open", baseline);
  const managed = deps?.managed ?? { runner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(), env: process.env };
  const current = async (check: Check = "current") => {
    const workspace = await native.value.refreshWorkspace();
    if (!workspace.ok) return fail(check, "workspace");
    const latest = await observePlanScope(git, caller, native.value, workspace.value);
    if (typeof latest === "string") return fail(check, latest);
    if (!isDeepStrictEqual(latest.scope, baseline.scope)) return fail(check, "scope");
    if (!await host.current()) return fail(check, "codex-catalog");
    const fresh = await refresh(AbortSignal.timeout(5_000));
    if (!fresh.ok || !isDeepStrictEqual(caller, fresh.value)) return fail(check, "capture");
    if (!stable()) return fail(check, "checkout");
    return latest.snapshot;
  };
  const scope = { ...roots, common, own, selectionId, holder, executionPath: root };
  const bind = (guard: { spent(): boolean; granted(): Promise<boolean> }): Writer => {
    const refuse = (check: Check, stage: Stage) => { fail(check, stage); return stale; };
    const bound: ManagedBoardDeps = {
      own, holder, runner, env: managed.env, inspectCandidate, installations: pair.value, now: () => new Date(),
      async refreshSessions() {
        const check = "refresh-sessions";
        if (!guard.spent()) return refuse(check, "spent");
        if (!await guard.granted()) return refuse(check, "grant-before");
        const snapshot = await current(check);
        if (!snapshot) return stale;
        if (!await guard.granted()) return refuse(check, "grant-after");
        return { ok: true, value: snapshot };
      },
      readClaudeInitiator() {
        if (!guard.spent()) return refuse("initiator", "spent");
        if (!stable()) return refuse("initiator", "checkout");
        const live = managedClaude(managed, true);
        if (!live.ok || !live.value.binding || !sameSession(live.value.binding, own)) return refuse("initiator", "ancestry");
        if (!isDeepStrictEqual(live.value.processes.get(sessionKey(own)), { pid: caller.pid, procStart: caller.procStart }))
          return refuse("initiator", "process");
        return live;
      },
    };
    return { ok: true, scope, git, bound };
  };
  return { pin, caller, git, current, bind, home: managed.claudeHome, generation: generation.value };
}
