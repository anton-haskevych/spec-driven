import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { rowKey } from "../../board/phase-keys";
import { decodeClaimRecord, type ClaimDocument } from "../../claims/document";
import { matchingMirror, validHolder } from "../../claims/managed-owner";
import { prClaimId } from "../../claims/pr-claim";
import { validClaimSha } from "../../claims/remote-documents";
import { remoteHolderName, sameHolder, type Holder } from "../../claims/remote-payload";
import { observedHere } from "../../commands/managed-status-claims";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../../context/request";
import { exactPhase, selectExecutePhase } from "../../context/select-phase";
import { fullCommit } from "../../core/commit";
import { isOffered, ownerOf } from "../../core/people";
import { samePhase } from "../../core/phase-title";
import type { Result } from "../../core/result";
import { resolveSpec } from "../../core/spec-folders";
import type { SpecState } from "../../core/spec-state";
import { hasFinishedStatus } from "../../graph/nodes";
import { readSpecFields } from "../../graph/spec-fields";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { DEFAULT_PR_GROUP, prBranch } from "../../plan/docs/pr-doc";
import { planWriteProblem } from "../../plan/read-plans";
import { readySet } from "../../ready/ready-set";
import { sessionLabel } from "../../sessions/label";
import { sameSession, sessionKey, sourceKey } from "../identity";
import type { SessionRef } from "../sessions";

interface Actor {
  own: SessionRef;
  holder: Holder;
  originKey: string;
}

export interface ManagedTarget {
  mode: "resume" | "execute";
  spec: string;
  phase: string;
  choice: "explicit" | "held" | "ready";
  ownership: "self" | "unclaimed";
  note: string;
}

const incomplete = { ok: false, reason: "Refresh the current plan, checkout, ownership and both session sources." } as const;
const reconcile = { ok: false, reason: "Reconcile the local claim and origin reservation before selecting a phase." } as const;

export function parseTargetRequest(argv: readonly string[], isSpec: (name: string) => boolean) {
  if (!Array.isArray(argv) || !argv.length || argv.length > 4
    || argv.some(word => typeof word !== "string" || !terminalWord(word) || /\s/.test(word)
      || !word.isWellFormed() || word.startsWith("-") || Buffer.byteLength(word) > 255)) return;
  const [mode] = argv;
  if (mode !== "resume" && mode !== "execute") return;
  const { name, hint } = parseContextRequest(argv, isSpec);
  if ((name && !SPEC_NAME.test(name)) || [mode, name, hint].filter(Boolean).join(" ") !== argv.join(" ")) return;
  if (hint && hint.toLowerCase() !== "next" && (!isPhaseId(hint) || hint.length > 32)) return;
  const phase = hint && hint.toLowerCase() !== "next" ? normalizePhaseHint(hint) : undefined;
  return { mode, name, phase, request: argv.join(" ") } as const;
}

function consistent({ record, claim }: ClaimDocument) {
  const source = claim.ref.source;
  const parsed = decodeClaimRecord(record, source.runtime === "claude" ? { ...source, runtime: "claude" } : undefined);
  return parsed.ok && isDeepStrictEqual(parsed.value.claim, claim);
}

function ownership(inputs: RuntimeBoardInputs, actor: Actor) {
  const { currentPath, base, worktrees, documents, remoteDocuments, snapshot, plans, counts } = inputs;
  const { own, holder, originKey } = actor;
  const trees = worktrees.filter(tree => tree.path === currentPath);
  const [tree] = trees;
  const sources = new Set(snapshot.coverage.map(c => sourceKey(c.source)));
  if (!validHolder(holder) || inputs.thisHost !== holder.host || !/^[a-f0-9]{64}$/.test(originKey)
    || base.fetch === "local" || !base.fetch.ok || !fullCommit(base.sha) || !remoteDocuments || plans.pending
    || counts.unknownBase || counts.unreadable || (plans.record.kind === "read"
      && (!plans.record.live || plans.record.view.tip.kind !== "at" || !fullCommit(plans.record.view.tip.sha)))
    || !tree?.branch || trees.length !== 1 || tree.detached || tree.locked || tree.prunable || !fullCommit(tree.head)
    || !observedHere(snapshot, own, currentPath) || sources.size !== snapshot.coverage.length
    || snapshot.coverage.some(c => c.state !== "complete")
    || new Set(snapshot.sessions.map(s => sessionKey(s.ref))).size !== snapshot.sessions.length
    || snapshot.sessions.some(s => !sources.has(sourceKey(s.ref.source)))
    || documents.some(d => !consistent(d) || !sources.has(sourceKey(d.claim.ref.source))
      || (d.record.originKey !== undefined && d.record.originKey !== originKey))
    || remoteDocuments.some(d => !consistent(d.document) || !validClaimSha(d.sha) || !validHolder(d.holder)
      || !validHolder(d.document.record.holder) || !sameHolder(d.holder, d.document.record.holder))) return incomplete;
  const self = snapshot.sessions.find(s => sameSession(s.ref, own));
  if (!self || self.status !== "busy" || self.attention || self.parent || self.continuation) return incomplete;
  const locals = documents.filter(row => sameSession(row.claim.ref, own));
  const remotes = remoteDocuments.filter(row => sameHolder(row.holder, holder) && sameSession(row.document.claim.ref, own));
  const [local] = locals;
  const [remote] = remotes;
  if (locals.length > 1 || remotes.length > 1) return { ok: false, reason: "Multiple claims belong to this session. Verify the intended phase." } as const;
  if ((local || remote) && (!local || !remote || !matchingMirror(local, remote, holder)
    || local.record.originKey !== originKey || local.claim.workspace !== currentPath || local.claim.branch !== tree.branch
    || local.claim.spec !== remote.document.claim.spec || local.claim.phase !== remote.document.claim.phase)) return reconcile;
  return { ok: true, local, remote, remoteDocuments } as const;
}

type Ownership = Extract<ReturnType<typeof ownership>, { ok: true }>;

function protectedPhases(state: SpecState, inputs: RuntimeBoardInputs, evidence: Ownership) {
  const spec = state.spec.name;
  const held = new Map<string, string>();
  const others = [
    ...inputs.documents.filter(d => d !== evidence.local).map(({ claim }) => ({
      claim, by: sessionLabel(claim.sessionName, claim.ref.id),
    })),
    ...evidence.remoteDocuments.filter(d => d !== evidence.remote).map(({ document: { claim }, holder }) => ({
      claim, by: remoteHolderName({ claim, holder }),
    })),
  ];
  for (const { id: phase, edges } of state.phases) {
    const group = edges.pr ?? DEFAULT_PR_GROUP;
    for (const { claim, by } of others) {
      if (claim.spec === spec && (samePhase(claim.phase, phase) || samePhase(claim.phase, prClaimId(group))))
        held.set(rowKey({ spec, phase }), by);
    }
  }
  return held;
}

export function resolveManagedTarget(argv: readonly string[], inputs: RuntimeBoardInputs, actor: Actor): Result<ManagedTarget> {
  try {
    const { nodes, plans, currentPath } = inputs;
    const request = parseTargetRequest(argv, name => nodes.has(name) || inputs.workspaces.some(tree => tree.states.has(name)));
    if (!request) return { ok: false, reason: "Use resume or execute with one spec and an optional phase." };
    const evidence = ownership(inputs, actor);
    if (!evidence.ok) return evidence;
    const mine = evidence.local?.claim;
    const changed = inputs.workspaces.find(workspace => workspace.path === currentPath)?.states;
    if (!request.name && !mine && changed && changed.size > 1)
      return { ok: false, reason: "Multiple specs changed here. Choose one of " + [...changed.keys()].sort().join(", ") + "." };
    const spec = request.name ?? mine?.spec ?? (changed?.size === 1 ? [...changed.keys()][0] : undefined);
    if (!spec || !SPEC_NAME.test(spec)) return { ok: false, reason: "Name the spec to continue." };
    if (mine && mine.spec !== spec) return reconcile;
    if (inputs.counts.duplicates.includes(spec)) return { ok: false, reason: "Ambiguous spec " + spec };
    const folder = resolveSpec(currentPath, spec);
    if (typeof folder === "string") return { ok: false, reason: folder };
    const problem = planWriteProblem(currentPath, plans, spec);
    if (problem) return { ok: false, reason: problem };
    const state = plans.state(folder);
    const node = nodes.get(spec) ?? inputs.workspaces.find(tree => tree.path === currentPath)?.branchOnly.get(spec);
    const effective = readSpecFields(folder.dir, plans.fields(spec));
    if (!state.hasProgress || !node || [node, { ...node, ...effective, status: effective.status }].some(current =>
      current.status === "paused" || current.meta.stale !== undefined || hasFinishedStatus(current)
        || !isOffered(ownerOf(current.meta), actor.holder.user)))
      return { ok: false, reason: "No active plan offered to this user for " + spec };
    const held = protectedPhases(state, inputs, evidence);
    const ready = readySet(state, nodes);
    const chosen = selectExecutePhase({ state, held, ready }, request.phase ?? mine?.phase);
    if (!chosen.ok) return chosen;
    const { phase, note } = chosen.value;
    if (!exactPhase(state.phases, phase.id) || !isPhaseId(phase.id) || phase.id !== normalizePhaseHint(phase.id)
      || !phase.entry?.trim() || !phase.code)
      return { ok: false, reason: "Missing, unsupported or ambiguous phase " + phase.id };
    if (mine && (mine.phase !== phase.id || mine.branch !== prBranch(spec, phase.edges.pr ?? DEFAULT_PR_GROUP))) return reconcile;
    const other = held.get(rowKey({ spec, phase: phase.id }));
    if (other) return { ok: false, reason: "Phase " + phase.id + " is held by " + other };
    if (!ready.ready.includes(phase)) return { ok: false, reason: "Phase " + phase.id + " is complete or blocked." };
    const choice = request.phase ? "explicit" : mine ? "held" : "ready";
    return { ok: true, value: { mode: request.mode, spec, phase: phase.id, choice, ownership: mine ? "self" : "unclaimed",
      note: choice === "held" ? "verified claim in this checkout" : note } };
  } catch { return incomplete; }
}
