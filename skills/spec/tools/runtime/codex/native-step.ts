import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { gitAt } from "../../core/git";
import { defaultBranch, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { delivered, executionApproval } from "../../launch/interactive-request-approval";
import { launchTitle, SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSession, sameSource } from "../identity";
import { readWriterGeneration } from "../writer-contract";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { installerCatalogs } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedSelection, type InstalledSelection } from "./installed-selection";
import { launchPrompt } from "./launch";
import { initialWriterProject } from "./writer-project";
import { managedReaders } from "./managed";
import { entryFile } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";
import { installedPair } from "./ownership-entry";
import { claudePeers } from "./peer-selection";

const stale = { ok: false, reason: "Pickup changed or cannot be verified. Repeat the explicit resume request." } as const;

type Step = [spec: string, phase: string, stage: "question" | "reply", mode: "resume" | "handoff" | "update" | "execute",
  readers?: RestartCatalogs, source?: "witnessed" | "feedback"];

async function captureStep([spec, phase, stage, mode, readers, source]: Step) {
  const catalogs = installerCatalogs(readers);
  if (!SPEC_NAME.test(spec) || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return stale;
  const cwd = realpathSync(process.cwd());
  const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../../..")));
  if (!assets.ok) return stale;
  const { root, revision } = assets.value;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok) return stale;
  if (!(await initialWriterProject(cwd, native.value)).ok) return stale;
  const { own, holder, common } = native.value;
  const continuation = mode === "update" || mode === "handoff";
  const attempt = source !== undefined || continuation ? delivered(common, cwd, own) : undefined;
  const firstLaunch = !!attempt && !continuation;
  if (source === "witnessed" && !firstLaunch) return stale;
  if (firstLaunch && (mode !== "execute" || stage !== "question")) return stale;
  if (attempt && (attempt.target.spec !== spec || attempt.target.phase !== phase
    || attempt.target.installation.revision !== revision || attempt.target.installation.root !== root)) return stale;
  const git = gitAt(cwd, systemRunner);
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value) return stale;
  const approval = attempt && executionApproval(common, own, holder, origin.value, attempt, catalogs?.codex, continuation);
  if (attempt && !approval) return stale;
  const captured = await captureRestartCodex({ cwd, expectedOwn: own, revision }, stage, catalogs?.codex,
    firstLaunch ? launchTitle(spec, mode, phase) : undefined, approval?.history);
  if (!captured.ok) return stale;
  const { executionPath, selectionId, matchesRequest } = captured.value;
  const canonical = executionPath === join(root, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(root, "skills/spec-" + mode + "/SKILL.md")) return stale;
  const inferred = activeOrientation();
  if (inferred && (attempt || delivered(common, cwd, own)
    || inferred.cwd !== cwd || inferred.executionPath !== executionPath || inferred.stage !== stage
    || inferred.revision !== revision || !isDeepStrictEqual(inferred.own, own) || inferred.selectionId !== selectionId
    || inferred.originalTurn !== captured.value.originalTurn || inferred.target.mode !== mode
    || inferred.target.spec !== spec || inferred.target.phase !== phase)) return stale;
  const prefix = (canonical ? mode + " " : "") + spec;
  const implicitFeedback = source === "feedback" && (mode === "resume" || mode === "execute")
    && !attempt && matchesRequest(prefix);
  const request = inferred?.request ?? (implicitFeedback ? prefix : prefix + " " + phase);
  if (firstLaunch ? !canonical || selectionId !== attempt.observed?.firstTurn || !matchesRequest(launchPrompt(attempt.target))
    : !matchesRequest(request)) return stale;
  return { ok: true, value: { cwd, assets, native, git, origin, approval, attempt, catalogs, captured, request } } as const;
}

type Capture = Extract<Awaited<ReturnType<typeof captureStep>>, { ok: true }>["value"];

function stepTarget({ cwd, git, attempt }: Capture, [spec, phase, , mode, , source]: Step) {
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "--short", "HEAD"]);
  const main = defaultBranch(cwd, systemRunner);
  if (!head.ok || !branch.ok || !main) return;
  const target = { spec, phase, branch: branch.value, defaultBranch: main, head: head.value, docs: loadSettings(cwd).docs };
  if (attempt && target.branch !== attempt.target.branch) return;
  if (attempt && mode === "execute" && target.head !== attempt.target.commit
    && (source !== "feedback" || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", attempt.target.commit, target.head]).ok)) return;
  return target;
}

export async function discoverNativeStep(...step: Step) {
  const found = await captureStep(step);
  if (!found.ok) return found;
  const mode = step[3];
  const target = stepTarget(found.value, step);
  if (!target) return stale;
  const { cwd, assets, native, git, origin, approval, attempt, catalogs, captured, request } = found.value;
  const { own, holder, common } = native.value;
  const { revision } = assets.value;
  const { executionPath, selectionId, refresh } = captured.value;
  const unloaded = !!approval && mode === "handoff"
    && !native.value.initial.sessions.some(row => sameSession(row.ref, approval.launcher));
  if (unloaded && (!approval.noteOnly?.(target.head) || hasUncommittedChanges(cwd, systemRunner))) return stale;
  const unchanged = () => realpathSync(process.cwd()) === cwd && isDeepStrictEqual(claimOriginKey(git), origin)
    && (!approval || approval.current());
  const input: InstalledSelection = {
    cwd, executionPath, revision, expectedOwn: own,
    async read(dir, source, signal) {
      if (signal.aborted || dir !== cwd || !unchanged()) return stale;
      const snapshot = { source, cwd, state: "complete" } as const;
      if (sameSource(source, CLAUDE_CODE_SOURCE)) {
        const sessions = await claudePeers(cwd, assets.value, native.value, signal, catalogs?.claude);
        return sessions && unchanged() ? { ok: true, value: { ...snapshot, sessions } } : stale;
      }
      if (!sameSource(source, LOCAL_CODEX)) return stale;
      const row = await refresh(signal);
      if (!row.ok || !unchanged()) return stale;
      const peers = approval ? await approval.peers(row.value, signal, unloaded) : [];
      if (!peers || !unchanged()) return stale;
      return { ok: true, value: { ...snapshot, sessions: [row.value, ...peers] } };
    },
  };
  const selected = await installedSelection(input, undefined, catalogs);
  if (!selected.ok || selected.value.selectionId !== selectionId) return stale;
  const selection = selected.value;
  const pair = installedPair(selection);
  if (!pair.ok) return stale;
  const args = ["--skill", executionPath, "--revision", revision, "--request", request];
  const base = { shared: true, expectedOwn: own, cwd, executionPath, revision, target } as const;
  const path = entryFile(git, own, target);
  if (!path.ok) return stale;
  const file = path.value;
  return { ok: true, value: { base, args, selection, input, holder, common, file, git, unchanged, catalogs, unloaded,
    launchCommit: attempt?.target.commit, approvalGeneration: approval?.generation, origin: origin.value,
    native: native.value, installations: pair.value, captured: captured.value } } as const;
}

export async function bindNativeStep(...args: Parameters<typeof discoverNativeStep>) {
  const observed = await discoverNativeStep(...args);
  if (!observed.ok) return observed;
  const { base, installations, unchanged } = observed.value;
  const floor = await withWorkspaceLease(base.cwd, systemRunner, async verifyLease =>
    readWriterGeneration({ projectDir: base.cwd, own: base.expectedOwn, runner: systemRunner, verifyLease, installations, inspectCandidate }));
  if (!floor.ok || (observed.value.approvalGeneration !== undefined && floor.value !== observed.value.approvalGeneration)
    || !unchanged()) return stale;
  return { ok: true, value: { ...observed.value, base: { ...base, generation: floor.value } } } as const;
}
