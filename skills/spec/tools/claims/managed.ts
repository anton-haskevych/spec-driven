import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { phaseActivity } from "../board/activity";
import type { RuntimeBoardInputs } from "../board/load";
import { isPhaseId, normalizePhaseHint } from "../context/request";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { SPEC_NAME } from "../launch/title";
import { specLayout } from "../pr/groups";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { decodeClaimRecord, type ClaimDocument } from "./document";
import { planClaim, validHolder, type ClaimChange, type ClaimRequest, type Reservation, type TakeContext } from "./managed-owner";
import { claimOriginKey, finishClaim, openClaimStore, publishClaim } from "./managed-store";
import { prClaimGroup } from "./pr-claim";
import type { Holder } from "./remote-payload";
import { takeRefusal } from "./rules";
import { pendingTakeover } from "./takeover-recovery";

export type { ClaimRequest, Reservation };

type ClaimTarget = Pick<ClaimRequest, "spec" | "phase" | "action">;
export type ClaimPreview = Omit<Extract<ClaimRequest, { expected: Reservation }>, "expected">;

export interface ManagedClaimDeps {
  own: SessionRef;
  holder: Holder;
  runner: Runner;
  verifyLease(): Result<true>;
  read(): Promise<Result<RuntimeBoardInputs>>;
  now(): string;
}

interface Observation {
  pair: Reservation;
  actor: TakeContext;
  head: string;
  pending: boolean;
}

function validDocument({ claim, record }: ClaimDocument): boolean {
  const { source } = claim.ref;
  const decoded = decodeClaimRecord(record, source.runtime === "claude" ? { runtime: "claude", key: source.key } : undefined);
  return decoded.ok && isDeepStrictEqual(decoded.value.claim, claim);
}

function evidence(inputs: RuntimeBoardInputs, request: ClaimTarget, originKey?: string): Result<Reservation> {
  const { base, documents, remoteDocuments } = inputs;
  if (!!originKey !== !!remoteDocuments || (originKey && (base.fetch === "local" || !base.fetch.ok))) {
    return { ok: false, reason: "fresh origin and claim evidence required" };
  }
  if (!documents.every(validDocument) || (remoteDocuments && !remoteDocuments.every(({ document }) => validDocument(document)))) {
    return { ok: false, reason: "invalid or inconsistent claim document" };
  }
  if (documents.some(({ record }) => record.originClaimSha !== undefined && (!originKey || record.originKey !== originKey))) {
    return { ok: false, reason: "origin changed for an existing local reservation" };
  }
  const matches = ({ claim }: ClaimDocument) => claim.spec === request.spec && claim.phase === request.phase;
  const locals = documents.filter(matches);
  const remotes = remoteDocuments?.filter(({ document }) => matches(document)) ?? [];
  if (locals.length > 1 || remotes.length > 1) return { ok: false, reason: "ambiguous claim target" };
  return { ok: true, value: { originKey, local: locals[0], remote: remotes[0] } };
}

function refusal(inputs: RuntimeBoardInputs, request: ClaimTarget): string | undefined {
  const { spec, phase, action } = request;
  if (action === "release") return;
  const { currentPath, workspaces, baseStates, nodes, joinedActivity } = inputs;
  const baseState = baseStates.get(spec);
  const ownState = workspaces.find((tree) => tree.path === currentPath)?.states.get(spec);
  const state = baseState ?? ownState;
  return takeRefusal(spec, phase, {
    currentPath, baseState, ownState, layout: state && specLayout(state, nodes.get(spec)?.specBranch),
    activity: action === "takeover" ? new Map() : phaseActivity(baseStates, workspaces, joinedActivity),
  });
}

async function observe(dir: string, request: ClaimTarget, deps: ManagedClaimDeps, originKey?: string): Promise<Result<Observation>> {
  const locked = deps.verifyLease();
  if (!locked.ok) return locked;
  const read = await deps.read();
  if (!read.ok) return read;
  const inputs = read.value;
  const { snapshot, currentPath: workspace } = inputs;
  const { own, holder } = deps;
  const observed = snapshot.sessions.filter((session) => sameSession(session.ref, own));
  const tree = inputs.worktrees.find((entry) => entry.path === workspace);
  if (!validHolder(holder) || observed.length !== 1 || observed[0]?.cwd !== workspace || !tree || workspace !== realpathSync(dir)) {
    return { ok: false, reason: "verified holder, session and current worktree required" };
  }
  const ownCoverage = snapshot.coverage.filter((entry) => sameSource(entry.source, own.source));
  if (ownCoverage.length !== 1 || ownCoverage[0]?.state !== "complete" || snapshot.coverage.some((entry) => entry.state === "unavailable")) {
    return { ok: false, reason: "claim requires complete session coverage" };
  }
  const pair = evidence(inputs, request, originKey);
  if (!pair.ok) return pair;
  const reason = refusal(inputs, request);
  if (reason) return { ok: false, reason };
  const actor = { own, holder, workspace, snapshot, branch: tree.branch, now: deps.now() };
  const pending = pendingTakeover(gitAt(dir, deps.runner), pair.value, tree.head);
  if (!pending.ok) return pending;
  return { ok: true, value: structuredClone({ pair: pair.value, actor, head: tree.head, pending: pending.value }) };
}

function sameWorkspace(first: Observation, last: Observation): boolean {
  const { actor } = first;
  return first.head === last.head && actor.branch === last.actor.branch && actor.workspace === last.actor.workspace
    && sameSession(actor.own, last.actor.own) && isDeepStrictEqual(actor.holder, last.actor.holder)
    && isDeepStrictEqual(first.pair.local, last.pair.local);
}

function compatible(first: Observation, last: Observation, change: ClaimChange, sha?: string): boolean {
  if (!sameWorkspace(first, last)) return false;
  const { remote } = last.pair;
  if (change.kind === "taken") {
    return remote?.sha === sha && isDeepStrictEqual(remote?.document.record, change.remote)
      && isDeepStrictEqual(remote?.holder, first.actor.holder);
  }
  return change.kind === "released" && !remote;
}

export async function inspectClaim(dir: string, request: ClaimTarget, deps: ManagedClaimDeps): Promise<Result<Observation>> {
  const { phase, spec } = request;
  const validPhase = (isPhaseId(phase) && normalizePhaseHint(phase) === phase) || prClaimGroup(phase) !== undefined;
  if (!SPEC_NAME.test(spec) || !validPhase || !["take", "takeover", "release"].includes(request.action)) {
    return { ok: false, reason: "invalid claim operation or target" };
  }
  const key = claimOriginKey(gitAt(dir, deps.runner));
  return key.ok ? observe(dir, request, deps, key.value) : key;
}

export async function previewClaim(dir: string, request: ClaimPreview, deps: ManagedClaimDeps): Promise<Result<Reservation>> {
  if (request.action !== "release" && request.action !== "takeover") return { ok: false, reason: "invalid preview action" };
  const observed = await inspectClaim(dir, request, deps);
  if (!observed.ok) return observed;
  const held = deps.verifyLease();
  if (!held.ok) return held;
  const { pair, actor } = observed.value;
  const plan = planClaim(pair, { ...request, expected: pair }, actor, observed.value.pending);
  return plan.ok ? { ok: true, value: pair } : plan;
}

export async function manageClaim(
  dir: string, request: ClaimRequest, deps: ManagedClaimDeps, beforeRelease?: (mirror: string) => Result<true>,
): Promise<Result<ClaimChange["kind"]>> {
  try {
    const first = await inspectClaim(dir, request, deps);
    if (!first.ok) return first;
    const { pair } = first.value;
    const preview = planClaim(pair, request, first.value.actor, first.value.pending);
    if (!preview.ok) return preview;
    const store = openClaimStore(gitAt(dir, deps.runner), request, pair, () => deps.verifyLease(), first.value.head);
    if (!store.ok) return store;
    try {
      const fresh = await observe(dir, request, deps, pair.originKey);
      if (!fresh.ok) return fresh;
      if (!sameWorkspace(first.value, fresh.value) || first.value.pending !== fresh.value.pending
        || !isDeepStrictEqual(pair.remote, fresh.value.pair.remote)) {
        return { ok: false, reason: "claim evidence changed while acquiring the local lock" };
      }
      const plan = planClaim(pair, request, fresh.value.actor, fresh.value.pending);
      if (!plan.ok) return plan;
      const change = plan.value;
      if (beforeRelease && (change.kind !== "released" || !pair.remote || !pair.local)) {
        return { ok: false, reason: "handoff requires a mirrored release" };
      }
      const published = publishClaim(store.value, change, beforeRelease);
      if (!published.ok) return published;
      if (published.value !== pair.remote?.sha) {
        const last = await observe(dir, request, deps, pair.originKey);
        if (!last.ok || !compatible(fresh.value, last.value, change, published.value)
          || !planClaim(pair, request, last.value.actor).ok) {
          return { ok: false, reason: "claim evidence changed after push; reconcile before continuing" };
        }
      }
      return finishClaim(store.value, change, published.value);
    } finally {
      store.value.lock.release();
    }
  } catch {
    return { ok: false, reason: "claim operation interrupted; reconcile local and origin evidence before continuing" };
  }
}
