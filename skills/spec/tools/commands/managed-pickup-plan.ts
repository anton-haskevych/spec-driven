import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseActivity } from "../board/activity";
import { rowKey } from "../board/phase-keys";
import type { RuntimeBoardInputs } from "../board/load";
import { prClaimId } from "../claims/pr-claim";
import { takeRefusal } from "../claims/rules";
import { parseFrontmatter } from "../core/frontmatter";
import type { Git } from "../core/git";
import { notesForPhase, phaseInFlightFile } from "../core/in-flight";
import { isOffered, ownerOf } from "../core/people";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { resolveSpec, type SpecFolder } from "../core/spec-folders";
import type { PhaseState, SpecState } from "../core/spec-state";
import { hasFinishedStatus, type SpecNode } from "../graph/nodes";
import { isOpen } from "../graph/neighborhood";
import { phasesInRef } from "../graph/relations";
import { readSpecFields } from "../graph/spec-fields";
import { launchLayout } from "../launch/published";
import { DEFAULT_PR_GROUP } from "../plan/docs/pr-doc";
import { laneOf, phasesOnBranch } from "../pr/groups";
import { openQuestionOn } from "../questions/on-phase";
import { readySet } from "../ready/ready-set";
import { NOTES_LAYOUT } from "../record/layout";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { sameActor } from "../sessions/session-doc";
import { publishedStart, type Predecessor } from "./published-start";

export interface PickupTarget {
  fresh?: true;
  spec: string;
  phase: string;
  branch: string;
  head: string;
  defaultBranch: string;
  docs: "main" | "branch";
}

export type PickupEvidence = { fresh: true; note?: never; after?: Predecessor } | { fresh?: never; note: string; after?: never };

type Plan = PickupEvidence & {
  state: SpecState;
  phase: PhaseState;
  recordNote: boolean;
  kind: "files" | "joined";
};

function covered(inputs: RuntimeBoardInputs, request: PickupTarget, own: SessionRef): boolean {
  const { base, counts, snapshot, currentPath, worktrees, plans } = inputs;
  const { record } = plans;
  if (base.fetch === "local" || !base.fetch.ok || base.branch !== request.defaultBranch || !inputs.remoteDocuments ||
    counts.unknownBase || counts.unreadable || counts.duplicates.includes(request.spec) ||
    (record.kind === "read" && (!record.live || record.view.tip.kind !== "at"))) return false;
  const trees = worktrees.filter((tree) => tree.path === currentPath);
  const tree = trees[0];
  if (trees.length !== 1 || !tree || tree.detached || tree.locked || tree.prunable ||
    tree.branch !== request.branch || tree.head !== request.head) return false;
  const sessions = snapshot.sessions.filter(({ ref }) => sameSession(ref, own));
  const source = snapshot.coverage.filter((entry) => sameSource(entry.source, own.source));
  return sessions.length === 1 && sessions[0]?.cwd === currentPath && source.length === 1 && source[0]?.state === "complete"
    && snapshot.coverage.every((entry) => entry.state === "complete")
    && ["claude", "codex"].every((runtime) => snapshot.coverage.some(({ source }) => source.runtime === runtime));
}

function validEdges(phase: PhaseState): boolean {
  const parsed = parseFrontmatter(phase.entry ?? "");
  if (parsed.kind !== "ok") return parsed.kind === "none";
  return ["needs", "needs-deployed", "same-files-as"].every((key) => {
    if (!(key in parsed.data)) return true;
    const raw = parsed.data[key];
    return (Array.isArray(raw) ? raw : [raw]).every((ref) =>
      typeof ref === "number" || (typeof ref === "string" && ref.trim().length > 0));
  });
}

function eligible(node: Pick<SpecNode, "meta" | "relations" | "status">, inputs: RuntimeBoardInputs, user: string): boolean {
  if (node.status === "paused" || node.meta.stale || !isOffered(ownerOf(node.meta), user)) return false;
  return !node.relations.some((relation) => {
    if (relation.type !== "needs") return false;
    const target = inputs.nodes.get(relation.target);
    return !target || inputs.counts.duplicates.includes(relation.target) || isOpen(target, relation)
      || !!(relation.phases && !phasesInRef(relation.phases, target.phases.map(({ id }) => id)).length);
  });
}

function offered(state: SpecState, inputs: RuntimeBoardInputs, user: string): boolean {
  const { spec } = state;
  const main = inputs.nodes.get(spec.name);
  if (main && (hasFinishedStatus(main) || !eligible(main, inputs, user))) return false;
  const parsed = parseFrontmatter(readFileSync(join(spec.dir, "CLAUDE.md"), "utf8"));
  if (parsed.kind === "invalid") return false;
  const fields = readSpecFields(spec.dir, inputs.plans.fields(spec.name));
  return !hasFinishedStatus({ ...fields, spec, phases: [], codeMapPaths: [] }) && eligible(fields, inputs, user);
}

function claimed(inputs: RuntimeBoardInputs, request: PickupTarget, phase: PhaseState): boolean {
  const group = prClaimId(phase.edges.pr ?? DEFAULT_PR_GROUP);
  const claims = [...inputs.documents, ...(inputs.remoteDocuments ?? []).map(({ document }) => document)];
  if (inputs.documents.some(({ claim }) => claim.workspace === inputs.currentPath)) return true;
  return claims.some(({ claim }) => claim.branch === request.branch ||
    (claim.spec === request.spec && (samePhase(claim.phase, request.phase) || samePhase(claim.phase, group))));
}

export function readyPlan(
  inputs: RuntimeBoardInputs, request: PickupTarget, actor: { own: SessionRef; user: string },
  heldCompletion?: (phase: PhaseState) => boolean,
): Result<{ state: SpecState; phase: PhaseState; active: boolean }> {
  const { currentPath, plans, baseStates, workspaces, joinedActivity, nodes } = inputs;
  const { spec, phase: id, branch } = request;
  if (plans.pending) return { ok: false, reason: "queued board changes must be reconciled before pickup" };
  if (!covered(inputs, request, actor.own)) return { ok: false, reason: "fresh native, workspace and origin evidence required" };
  const checked = !heldCompletion || plans.isJoined(spec) ? plans : {
    ...plans, state(folder: SpecFolder) {
      const state = plans.state(folder);
      return { ...state, phases: state.phases.map(row =>
        row.id === id && row.done && !row.deployed && heldCompletion(row) ? { ...row, done: false } : row) };
    },
  };
  const loaded = launchLayout(currentPath, checked, spec, id);
  if (!loaded.ok) return loaded;
  const { state, layout } = loaded.value;
  const phase = phasesOnBranch(layout, branch).find((row) => row.id === id);
  if (!phase || laneOf(layout, branch) || layout.finalPr?.head === branch || branch === request.defaultBranch)
    return { ok: false, reason: "pickup requires the phase's ordinary published PR branch" };
  const joined = plans.joined(spec);
  if (baseStates.get(spec)?.phases.some((row) => samePhase(row.id, id) && row.done))
    return { ok: false, reason: "requested phase already complete on the default branch" };
  if (joined?.spec.stale || !offered(state, inputs, actor.user))
    return { ok: false, reason: "spec unavailable to this owner or blocked by a dependency" };
  if ((!joined && !validEdges(phase)) || !readySet(state, nodes).ready.includes(phase))
    return { ok: false, reason: "requested phase dependencies are unresolved" };
  if (claimed(inputs, request, phase)) return { ok: false, reason: "outstanding phase, branch or PR claim" };
  const activity = phaseActivity(baseStates, workspaces, structuredClone(joinedActivity));
  const refusal = takeRefusal(spec, id, { layout, currentPath, ownState: state, baseState: baseStates.get(spec), activity });
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, value: { phase, state, active: activity.has(rowKey(request)) } };
}

export async function laterStart(cwd: string, target: PickupTarget, git: Git, actor: { own: SessionRef; user: string },
  read: () => Promise<Result<RuntimeBoardInputs>>) {
  if (target.docs !== "main") return;
  const folder = resolveSpec(cwd, target.spec);
  if (typeof folder === "string" || lstatSync(join(folder.dir, phaseInFlightFile(target.phase)), { throwIfNoEntry: false })) return;
  const board = await read();
  if (!board.ok || board.value.base.sha === target.head) return;
  const fresh = { ...target, fresh: true } as const;
  const plan = pickupPlan(board.value, fresh, actor, git);
  if (plan.ok && plan.value.after) return { target: fresh, prior: plan.value.after.phase, main: board.value.base.sha };
}

export function pickupPlan(
  inputs: RuntimeBoardInputs, request: PickupTarget, actor: { own: SessionRef; user: string },
  resumeGit?: Git,
): Result<Plan> {
  const ready = readyPlan(inputs, request, actor);
  if (!ready.ok) return ready;
  const { state, phase, active } = ready.value;
  const { spec, phase: id, branch } = request;
  const joined = inputs.plans.joined(spec);
  if (joined && openQuestionOn(joined, id)) return { ok: false, reason: "phase has an unanswered question" };
  if (request.fresh !== undefined) {
    const tasks = phase.summary?.deliverables;
    const published = inputs.baseStates.get(spec);
    const base = published?.phases.find((row) => row.id === id);
    const priorSession = inputs.sessionDocs.some((session) => session.branch === branch
      && !sameActor(session, { ref: actor.own, host: inputs.thisHost }));
    const priorPr = inputs.prs !== "local" && inputs.prs.ok && inputs.prs.value.some((pr) => pr.branch === branch);
    if (request.fresh !== true || joined || !published || !base || base.entry !== phase.entry
      || priorSession || priorPr || phase.deployed || base.deployed || !tasks || tasks.checked || !tasks.unchecked || active
      || notesForPhase(state.inFlight ?? [], id, phase.edges.pr).length)
      return { ok: false, reason: "fresh start requires an untouched file phase at the published default tip" };
    if (request.head === inputs.base.sha) return { ok: true, value: { phase, state, fresh: true, recordNote: false, kind: "files" } };
    const start = resumeGit && publishedStart(resumeGit, inputs.currentPath, request, actor.own, inputs.base.sha, state, published);
    if (!start) return { ok: false, reason: "cannot verify an untouched phase after a published predecessor" };
    return { ok: true, value: { phase, state, fresh: true, after: start.proof, recordNote: false, kind: "files" } };
  }
  const recordNote = !!joined && joined.spec.layout >= NOTES_LAYOUT;
  const note = state.inFlight?.find((row) => row.file === phaseInFlightFile(id))?.text;
  const handoff = joined?.phases.find((row) => row.id === id)?.handoff;
  if (!note?.trim() || (recordNote && !handoff?.note.trim())) return { ok: false, reason: "durable phase note required" };
  return { ok: true, value: { phase, state, note, recordNote, kind: joined ? "joined" : "files" } };
}
