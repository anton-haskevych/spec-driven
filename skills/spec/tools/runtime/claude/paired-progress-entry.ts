import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { defaultBranch, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { inspectCandidate } from "../codex/candidate";
import { cycleReaders } from "../codex/cycle-readers";
import { originalProof } from "../codex/entry-recovery";
import type { EntryReceipt } from "../codex/entry-success";
import { pinnedWriterHost, type InstalledSelection } from "../codex/installed-selection";
import { managedReaders } from "../codex/managed";
import { entryFile, readEntry, validOperation } from "../codex/managed-entry-intent";
import { installedPair } from "../codex/ownership-entry";
import { entryOperation } from "../codex/shared-handoff";
import { sameSession } from "../identity";
import { captureActiveClaude, type ClaudeEntryReceipt } from "./active-capture";
import { activeHandoffCatalog } from "./active-handoff-readers";
import { validClaudePickup, type ClaudePickupAuthority } from "./paired-confirm";
import { claudeResumeTarget } from "./paired-context";
import type { ClaudePairedDeps } from "./paired-entry";

type Pickup = Extract<Awaited<ReturnType<ClaudePickupAuthority["read"]>>, { ok: true }>["value"];
export type Confirmed = Extract<Pickup, { kind: "confirmed-resume" }>;

export type ClaudeStepInput = { cwd: string; request: string; generation: string; receipt: EntryReceipt };
export type ClaudeStepScope = {
  caller: ClaudeEntryReceipt; selectionId: string; request: string; generation: string; receipt: EntryReceipt;
  confirmation: Confirmed["scope"]["confirmation"]; orientation: string; head: string;
};
type StageB = { receipt: EntryReceipt; pickup: Confirmed; orientation: string };
export type ClaudeDecision<S> = { scope: S; stageB: StageB; turn: string; approved: boolean; unanswered: boolean };

export interface ClaudeAuthority<S> {
  read: InstalledSelection["read"];
  authorize(scope: S, signal: AbortSignal): Promise<Result<ClaudeDecision<S>>>;
}

export type ActiveClaudeAuthority<S> = Pick<ClaudeAuthority<S>, "authorize"> & { read?: never };

export function validClaudeDecision<S extends ClaudeStepScope>(scope: S, decision: ClaudeDecision<S>, previous: string[] = []) {
  const { stageB: { pickup }, turn } = decision;
  const { caller, confirmation, selectionId, generation, receipt, orientation } = scope;
  const prior = pickup.scope;
  const resumed = claudeResumeTarget(prior.request);
  if (prior.action !== "confirm" || prior.firstStart?.step === "sync" || !validClaudePickup(prior, pickup) || prior.generation !== generation
    || !prior.receipt.selectionId || prior.receipt.selectionId === caller.selectionId || !/^[a-f0-9]{64}$/.test(prior.packDigest)
    || resumed?.spec !== confirmation.spec || resumed.phase !== confirmation.phase
    || !isDeepStrictEqual(prior.confirmation, confirmation)
    || !isDeepStrictEqual({ ...prior.receipt, selectionId: caller.selectionId }, caller)) return false;
  const ids = [pickup.completed, pickup.turn, ...previous, turn];
  const reserved = [selectionId, caller.selectionId, caller.ref.id, prior.receipt.selectionId];
  return new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && id.length <= 512
    && id.trim() === id && terminalWord(id) && !reserved.includes(id))
    && isDeepStrictEqual(decision, { scope, stageB: { receipt, pickup, orientation }, turn, approved: true, unanswered: false });
}

async function authorize<S extends ClaudeStepScope>(read: ClaudeAuthority<S>["authorize"], scope: S,
  validate: (scope: S, decision: ClaudeDecision<S>) => boolean) {
  const signal = AbortSignal.timeout(5_000);
  const expired = Promise.withResolvers<undefined>();
  signal.addEventListener("abort", () => expired.resolve(undefined), { once: true });
  const reply = await Promise.race([read(structuredClone(scope), signal), expired.promise]);
  if (reply?.ok === true && !signal.aborted && validate(scope, reply.value)) return structuredClone(reply.value);
}

async function initCatalog(caller: ClaudeEntryReceipt, read: InstalledSelection["read"], deps?: ClaudePairedDeps) {
  const { cwd, ref: own, assetsAtEntry: { root: executionPath, revision, version } } = caller;
  const host = pinnedWriterHost({ cwd, revision, expectedOwn: own, executionPath, read },
    deps && { claude: deps.capture.marketplace, codex: deps.codex });
  const peer = await host.readHost(cwd, LOCAL_CODEX, AbortSignal.timeout(5_000));
  const self = await host.readHost(cwd, own.source, AbortSignal.timeout(5_000));
  const codex = peer.ok && peer.value.installations[0];
  const { selectionId, readHost } = host;
  if (self.ok && selectionId && codex && codex.version === version)
    return { codex, selectionId, readHost };
}

// Rebuild the original confirmed entry. The current invocation must independently prove its
// process, installed pair and exact permission on every guarded read.
export async function bindClaudeStep<S extends ClaudeStepScope>(
  input: ClaudeStepInput, mode: "update" | "handoff", authority: ClaudeAuthority<S> | ActiveClaudeAuthority<S>,
  validate: (scope: S, decision: ClaudeDecision<S>) => boolean, deps?: ClaudePairedDeps,
  source: "init" | "active" = "init", retry: boolean | "joined" = false,
) {
  const { cwd, request, generation, receipt } = input;
  const { mode: requested, name: spec, hint } = parseContextRequest([request], () => true);
  if (requested !== mode || !spec || !SPEC_NAME.test(spec) || !hint || !isPhaseId(hint) || !generation) return;
  const phase = normalizePhaseHint(hint);
  const active = await captureActiveClaude(AbortSignal.timeout(5_000), deps?.capture);
  if (!active.ok || active.value.receipt.cwd !== cwd) return;
  const { receipt: caller, refresh } = active.value;
  const { common, ref: own, assetsAtEntry: { root: claudeRoot, revision } } = caller;
  const native = await managedReaders(cwd, "claude", deps?.managed);
  if (!native.ok || native.value.common !== common || !sameSession(native.value.own, own)) return;
  const { holder } = native.value;
  const host = source === "active"
    ? mode === "handoff" && !("read" in authority) && await activeHandoffCatalog(caller, deps)
    : authority.read && await initCatalog(caller, authority.read.bind(authority), deps);
  if (!host) return;
  const { selectionId, codex } = host;
  const roots = { cwd, runtime: "claude", claudeRoot, codexRoot: codex.root, revision } as const;
  const pair = installedPair(roots);
  if (!pair.ok) return;
  const git = gitAt(cwd, systemRunner);
  const origin = claimOriginKey(git);
  const branch = git.out(["branch", "--show-current"]);
  const base = defaultBranch(cwd, systemRunner);
  const tip = git.out(["rev-parse", "HEAD"]);
  if (!origin.ok || !origin.value || !branch.ok || !branch.value || !base || !tip.ok || !fullCommit(tip.value)) return;
  const head = tip.value;
  const live = { spec, phase, branch: branch.value, defaultBranch: base, docs: loadSettings(cwd).docs, head };
  const file = entryFile(git, own, live);
  if (!file.ok || (retry && (source !== "active" || mode !== "handoff"))) return;
  const attempt = readEntry(file.value + ".handoff");
  if ((attempt !== undefined) !== !!retry) return;
  const orientation = readEntry(file.value + ".claude");
  const saved = parseJson(readEntry(file.value) ?? "");
  if (!orientation || !/^[a-f0-9]{64}$/.test(orientation) || !isRecord(saved) || !isRecord(saved.target)
    || typeof saved.target.head !== "string" || !fullCommit(saved.target.head) || !isRecord(saved.resume)) return;
  if (saved.target.fresh && (source !== "active" || mode !== "handoff" || live.docs !== "main" || saved.resume.plan !== "files")) return;
  const target = { ...live, head: saved.target.head, ...(saved.target.fresh === true && { fresh: true as const }) };
  const joined = saved.resume.plan === "joined";
  if (retry && joined !== (retry === "joined")) return;
  if (joined && receipt.registration.kind !== "registered") return;
  const plan = joined && receipt.registration.kind === "registered"
    ? { kind: "joined", recordHead: receipt.registration.sha } as const : { kind: "files" } as const;
  const baseRequest = { shared: true, cwd, expectedOwn: own, generation, target, revision } as const;
  const op = entryOperation({ ...baseRequest, plan, runtime: "claude" }, saved, native.value);
  if (op?.action !== "confirm" || !validOperation(op) || op.confirmation.originKey !== origin.value) return;
  const editDeps = { ...native.value, runner: systemRunner, installations: pair.value,
    inspectCandidate, now: () => new Date().toISOString() };
  const proof = originalProof(cwd, op, editDeps);
  if (!proof?.current() || !isDeepStrictEqual(proof.receipt, receipt)) return;
  const marker = file.value + ".claude-note";
  const before = readEntry(marker);
  const commonScope = { caller, selectionId, request, generation, receipt, confirmation: op.confirmation, orientation, head };
  const unchanged = () => proof.current() && readEntry(marker) === before && readEntry(file.value + ".claude") === orientation
    && (!retry || readEntry(file.value + ".handoff") === attempt)
    && isDeepStrictEqual(origin, claimOriginKey(git)) && isDeepStrictEqual(tip, git.out(["rev-parse", "HEAD"]));
  let approved: ClaudeDecision<S> | undefined;
  const read = authority.authorize.bind(authority);
  const current = async () => {
    if (approved && !isDeepStrictEqual(approved, await authorize(read, approved.scope, validate))) return false;
    if ("current" in host && !await host.current()) return false;
    const fresh = await refresh(AbortSignal.timeout(5_000));
    return fresh.ok && isDeepStrictEqual(fresh.value, caller) && unchanged();
  };
  const selection = { ...roots, own, selectionId };
  const ports: Parameters<typeof cycleReaders>[1] = {
    runner: systemRunner, native: (dir, runtime) => managedReaders(dir, runtime, deps?.managed), readHost: host.readHost, current,
  };
  const approve = async (proposal: S) => {
    approved = await authorize(read, proposal, validate);
    if (approved && isDeepStrictEqual(approved.stageB.pickup.scope.codex, codex) && await current()) return approved;
  };
  return { selection, holder, common, target, head, plan, baseRequest, proof, op, editDeps, git, file: file.value,
    marker, before, commonScope, ports, approve, unchanged, roots };
}
