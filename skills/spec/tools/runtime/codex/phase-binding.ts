import type { PriorApprovalReader } from "./pre-send-recovery";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { gitAt, gitCommonDir } from "../../core/git";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { resolveIdentity } from "../resolve-identity";
import { GENERATION, verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { turnToken } from "./entry-success";
import { installedSelection, installedWriterHost, type InstalledSelection, type InstalledSelectionDeps } from "./installed-selection";
import type { managedReaders } from "./managed";
import { entryFile } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import type { PhasePickup } from "./phase-pickup";
import { unchangedClaims } from "./paired-operations-scope";
import { managedWriterPort } from "./writer-project";

type Native = Extract<Awaited<ReturnType<typeof managedReaders>>, { ok: true }>["value"];

export interface PhaseBinding extends Omit<PhasePickup, "native" | "readHost"> {
  target: PickupTarget;
  selectionId: string;
  replyTo?: string;
  input: InstalledSelection;
  native: Native;
  catalogs: Pick<InstalledSelectionDeps, "claude" | "codex">;
  priorApproval?: PriorApprovalReader;
  completed(turn: string): Promise<boolean>;
}

const stale = { ok: false, reason: "Verify the paired project, original caller and exact phase turn." } as const;

function observations(port: PhaseBinding, preview: boolean) {
  const { runner, native, input, project, catalogs: { claude, codex } } = port;
  const readHost = installedWriterHost(input, { claude, codex });
  const sessions: typeof managedReaders = async (cwd, runtime) =>
    cwd === input.cwd && runtime === "codex" ? { ok: true, value: native } : stale;
  const inventory = () => {
    const readers = managedWriterPort(readHost, { runner, sessions });
    const readProject = preview ? async () => ({ ok: true, value: project } as const) : readers.readProject;
    return { sessions: readers.sessions, readProject, claude, codex };
  };
  return { readHost, sessions, inventory };
}

export async function bindPhase(port: PhaseBinding, mode: "resume" | "execute" | "update" | "handoff", preview = false) {
  const { input, native, env, runner, generation, selectionId, originalTurn } = port;
  const { cwd, executionPath, revision } = input;
  const { binding, replyTo } = port;
  if (!GENERATION.test(generation) || (selectionId === originalTurn ? replyTo !== undefined : replyTo !== originalTurn)) return stale;
  const { own, common, holder } = native;
  const target = structuredClone(port.target);
  const identity = () => resolveIdentity({ env, sources: [LOCAL_CODEX] });
  const actor = identity();
  if (!actor.ok || env.CODEX_HOME || !isDeepStrictEqual(actor.value, own) || !isDeepStrictEqual(own, input.expectedOwn)
    || !turnToken(selectionId) || !turnToken(originalTurn) || !port.binding || port.cwd() !== cwd
    || !port.catalogs?.claude || !port.catalogs.codex || target.fresh
    || (target.docs !== "main" && target.docs !== "branch")) return stale;
  if (preview && (!isDeepStrictEqual(native.initial, port.inputs.snapshot) || !isDeepStrictEqual(holder, port.project.holder)
    || port.inputs.currentPath !== cwd || port.project.currentPath !== cwd || !unchangedClaims(port.project, port.inputs))) return stale;
  const git = gitAt(cwd, runner);
  const dir = gitCommonDir(git);
  const origin = claimOriginKey(git);
  const path = entryFile(git, own, target);
  if (!dir.ok || dir.value !== common || !origin.ok || !origin.value || !path.ok) return stale;
  const { readHost, sessions, inventory } = observations(port, preview);
  const selected = await installedSelection(input, undefined, inventory());
  if (!selected.ok || selected.value.selectionId !== selectionId) return stale;
  const selection = selected.value;
  const canonical = executionPath === join(selection.codexRoot, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(selection.codexRoot, "skills/spec-" + mode + "/SKILL.md")) return stale;
  const pair = installedPair(selection);
  if (!pair.ok) return stale;
  const unchanged = () => port.cwd() === cwd && isDeepStrictEqual(identity(), actor) && !env.CODEX_HOME
    && isDeepStrictEqual(origin, claimOriginKey(git)) && isDeepStrictEqual(dir, gitCommonDir(git))
    && port.generation === generation && port.binding === binding && port.replyTo === replyTo
    && input.executionPath === executionPath && input.revision === revision && input.cwd === cwd
    && port.selectionId === selectionId && port.originalTurn === originalTurn && isDeepStrictEqual(port.target, target);
  if (!unchanged()) return stale;
  const installations = pair.value;
  const base = { shared: true, expectedOwn: own, target, cwd, executionPath, revision, generation } as const;
  const current = async () => unchanged() && await port.current() && unchanged();
  return { ok: true, value: { base, file: path.value, selection, holder, common, input, native, git, origin: origin.value,
    installations, unchanged, current, captured: port, runner, env, sessions, readHost, inventory } } as const;
}

type BoundPhase = Extract<Awaited<ReturnType<typeof bindPhase>>, { ok: true }>["value"];

function phaseFloor(bound: BoundPhase) {
  const { base: { cwd, generation }, installations, runner, selection: { own } } = bound;
  return withWorkspaceLease(cwd, runner, async verifyLease =>
    verifyWriter({ projectDir: cwd, own, runner, installations, inspectCandidate, verifyLease }, generation));
}

export async function continuePhase(port: PhaseBinding, target: Pick<PickupTarget, "spec" | "phase">,
  mode: "resume" | "execute" | "update" | "handoff" | "release") {
  if (target.spec !== port.target.spec || target.phase !== port.target.phase) return stale;
  const bound = await bindPhase(port, mode === "release" ? "handoff" : mode);
  if (!bound.ok) return stale;
  const { base, selection, current } = bound.value;
  const canonical = base.executionPath === join(selection.codexRoot, "skills/spec/SKILL.md");
  if (mode === "release" && !canonical) return stale;
  const prefix = (canonical ? mode + " " : "") + target.spec;
  if (!port.matchesRequest(prefix + " " + target.phase) && (mode === "update" || mode === "handoff" || mode === "release" || !port.matchesRequest(prefix))) return stale;
  return (await phaseFloor(bound.value)).ok && await current() ? bound : stale;
}
