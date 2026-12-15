import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../../board/load";
import { buildRuntimeBoard } from "../../../board/runtime-board";
import { prClaimGroup } from "../../../claims/pr-claim";
import { fullCommit } from "../../../core/commit";
import { ownerOf } from "../../../core/people";
import type { Result } from "../../../core/result";
import { DEFAULT_PR_GROUP, prBranch, type PrDoc } from "../../../plan/docs/pr-doc";
import { prDocsFolder, questionsFolder } from "../../../plan/kinds";
import { defaultPrDoc, specBranchStartProblems } from "../../../plan/ops/spec-branch";
import { joinedPhaseMarks, readWritablePlan, type JoinedPlan } from "../../../plan/state-source";
import { HOLD_LABEL } from "../../../pr/actions/hold";
import type { PrRow } from "../../../pr/checks/rollup";
import { specLayout, type SpecLayout } from "../../../pr/groups";
import { questionRows, type QuestionRow } from "../../../questions/list";
import { aboutOf } from "../../../questions/question-doc";
import { FIELDS_LAYOUT } from "../../../record/layout";
import type { RecordView } from "../../../record/view";
import { sameSession, sameSource, sessionKey, sourceKey } from "../../../runtime/identity";
import type { ManagedTickPorts } from "./managed-tick";
import type { ManagedOffer, ManagedTickWorld } from "../../../crew/managed-tick-picks";
import { managedOffers, reviewBlocked, type ManagedChoice, type ManagedPlacements } from "./managed-world-offers";
import { boardScope, boardSpecOffered, inScope, isRunOpen } from "../../../crew/scope";
import type { ReadAuthority, WorkerAuthorityEvidence } from "../../../crew/worker-authority";

export interface ManagedWorldSample extends Omit<WorkerAuthorityEvidence, "selection">, ManagedPlacements,
  Pick<ManagedTickWorld, "run" | "otherRuns" | "held" | "noLaunch"> {
  exclusive?: { sample: string; source: import("../../../runtime/sessions").SourceRef; current(): boolean };
  inputs: RuntimeBoardInputs;
  now: Date;
}

const INCOMPLETE = { ok: false, reason: "incomplete crew board, run or ownership evidence" } as const;

export function managedWorldCovered({ inputs, current, installations, sample, exclusive }: ManagedWorldSample): boolean {
  const { snapshot: { sessions, coverage }, base, counts, plans, remoteDocuments } = inputs;
  const sources = new Map(coverage.map(c => [sourceKey(c.source), c.state]));
  return base.fetch !== "local" && base.fetch.ok && fullCommit(base.sha) && Array.isArray(remoteDocuments)
    && plans.pending === 0 && counts.unknownBase === 0 && counts.unreadable === 0 && !counts.duplicates.length
    && sources.size === coverage.length && coverage.every(c => c.state === "complete" || c.state === "verified-absent")
    && (exclusive ? exclusive.sample === sample && exclusive.current() && coverage.length === 1
      && sameSource(exclusive.source, current.owner.session.source) && sources.get(sourceKey(exclusive.source)) === "complete"
      && remoteDocuments.every(d => sameSource(d.document.claim.ref.source, exclusive.source))
      && inputs.sessionDocs.every(d => sameSource(d.ref.source, exclusive.source))
      : ["claude", "codex"].every(runtime => coverage.some(c => c.source.runtime === runtime)))
    && installations.every(i => sources.has(sourceKey(i.source)))
    && inputs.documents.every(d => sources.has(sourceKey(d.claim.ref.source)))
    && sessions.every(s => sources.get(sourceKey(s.ref.source)) === "complete")
    && new Set(sessions.map(s => sessionKey(s.ref))).size === sessions.length
    && sessions.some(s => sameSession(s.ref, current.owner.session) && s.cwd === inputs.currentPath);
}

export function openQuestions(view: RecordView, plan: JoinedPlan, all: readonly QuestionRow[]) {
  const spec = plan.spec.name;
  const rows = all.filter(q => q.spec === spec);
  if (rows.length !== view.paths().filter(path => path.startsWith(questionsFolder(spec))).length) return;
  const open = rows.filter(q => !q.answer);
  for (const row of open) {
    if (!row.version) return;
    const target = aboutOf(row.about);
    if (!target) continue;
    const phase = plan.phases.find(p => p.id === target.phase);
    if (target.spec !== spec || !phase || (target.task && !phase.tasks.some(t => t.id === target.task))) return;
  }
  return open;
}

export function verifiedSpec(view: RecordView, inputs: RuntimeBoardInputs, spec: string, layout: SpecLayout) {
  const plan = readWritablePlan(view, spec);
  const node = inputs.nodes.get(spec);
  const state = inputs.states.get(spec);
  if (!plan || plan.spec.layout < FIELDS_LAYOUT || !state?.inFlight || state.spec.name !== spec || !node || node.spec.name !== spec
    || ownerOf(node.meta) !== plan.spec.owner || node.meta.ship !== plan.spec.ship || node.status !== plan.spec.status
    || !isDeepStrictEqual(node.specBranch, plan.spec.specBranch) || plan.spec.stale
    || !isDeepStrictEqual(node.phases, joinedPhaseMarks(plan))
    || !isDeepStrictEqual(state.phases.map(({ id, done, deployed }) => ({ id, done, deployed })), node.phases)
    || state.phases.some(({ edges, code }, i) => {
      const phase = plan.phases[i];
      return !phase || !edges.declared || code !== phase.code || edges.pr !== phase.pr
        || !isDeepStrictEqual(edges.needs, phase.needs)
        || !isDeepStrictEqual(edges.needsDeployed, phase.needsDeployed ?? [])
        || !isDeepStrictEqual(edges.sameFilesAs, phase.sameFilesAs ?? []);
    })
    || (node.specBranch && specBranchStartProblems(plan, node.specBranch).length)) return;
  const docs = inputs.prDocs.get(spec);
  const groups = [...layout.groups.keys(), ...(layout.finalPr ? [DEFAULT_PR_GROUP] : [])];
  if (!docs || docs.length !== view.paths().filter(p => p.startsWith(prDocsFolder(spec))).length
    || groups.some(group => !docs.some(d => d.group === group && d.branch === prBranch(spec, group)))) return;
  const final = layout.finalPr && defaultPrDoc(view, spec);
  if (layout.finalPr && (final?.group !== DEFAULT_PR_GROUP || final.branch !== layout.finalPr.head)) return;
  return { node, plan, docs, final };
}

type Review = NonNullable<ManagedTickWorld["reviews"]>[number];

function currentReview(spec: string, doc: PrDoc, listed: PrRow[], trees: ManagedPlacements["checkouts"],
  base: RuntimeBoardInputs["base"]): Review | undefined {
  const [row] = listed;
  if (listed.length !== 1 || !row || row.draft || row.number !== doc.number || row.branch !== doc.branch
    || (doc.state !== "open" && doc.state !== "green") || !row.headRefOid || !fullCommit(row.headRefOid)
    || row.headRefOid !== doc.headRefOid || trees.length > 1) return;
  const { number, headRefOid: head } = row;
  const target = { spec, group: doc.group, number, head };
  const tree = trees[0];
  const pr = tree?.pr;
  if (tree && (!pr || pr.number !== number || pr.state !== "OPEN" || pr.isDraft || pr.crossRepository
    || pr.headRefName !== doc.branch || pr.headRefOid !== head || pr.deployment !== "clear"
    || pr.origin !== tree.assignment.base.url || pr.baseRefName !== base.branch || pr.baseRefOid !== base.sha
    || tree.assignment.branch !== doc.branch || tree.assignment.head !== head
    || pr.review !== (row.review ?? "none"))) return;
  if (row.review === "changes-requested" || row.review === "approved") {
    if (pr?.reviewedHead !== head) return;
    if (row.review === "changes-requested") return { ...target, reason: row.review };
  }
  if (row.review === "review-required") return { ...target, reason: row.review };
  if (pr && reviewBlocked(pr)) return;
  if ([row, pr].some(p => p?.labels?.some(label => label.toLowerCase() === HOLD_LABEL)))
    return { ...target, reason: "hold-for-review" };
}

function worldOf(sample: ManagedWorldSample, choices: readonly ManagedChoice[]): Result<ManagedTickWorld> {
  const { inputs, now, run, otherRuns, current, projectShip } = sample;
  const { plans: { record }, states, nodes, prs } = inputs;
  if (run.spec !== (current.spec ?? undefined) || run.runner !== current.runner || run.state !== sample.state
    || sample.coverage !== "complete" || !Array.isArray(sample.held) || !Array.isArray(run.unanswered)
    || otherRuns.some(other => other.spec === run.spec) || ![null, "auto", "hold-for-review"].includes(projectShip)
    || !managedWorldCovered(sample) || prs === "local" || !prs.ok || record.kind !== "read" || !record.live
    || record.view.tip.kind !== "at" || !fullCommit(record.view.tip.sha)) return INCOMPLETE;

  const board = buildRuntimeBoard(inputs, now, current.runner, current.owner.session);
  const all = questionRows(record.view, true);
  const layouts = new Map<string, SpecLayout>();
  for (const spec of current.spec === null ? nodes.keys() : [current.spec]) {
    const node = nodes.get(spec);
    const state = states.get(spec);
    if (!node || !state) return INCOMPLETE;
    if (current.spec === null && (!boardSpecOffered(node, current.runner) || !inputs.plans.fields(spec))) continue;
    layouts.set(spec, specLayout(state, node.specBranch));
  }
  const questions: QuestionRow[] = [];
  const authorizedOffers: ManagedOffer[] = [];
  const held = [...sample.held];
  const reviews: Review[] = [];
  const scope = current.spec === null ? boardScope(otherRuns.filter(isRunOpen), layouts) : { spec: current.spec };
  for (const [spec, layout] of layouts) {
    if (!inScope(spec, scope)) continue;
    const verified = verifiedSpec(record.view, inputs, spec, layout);
    if (!verified) return INCOMPLETE;
    const { node, plan, docs, final } = verified;
    const pending = openQuestions(record.view, plan, all);
    if (!pending) return { ok: false, reason: "unverified crew questions" };
    questions.push(...pending);
    const offers = managedOffers(choices, sample, board, node, layout);
    authorizedOffers.push(...offers);
    for (const doc of docs) {
      const listed = prs.value.filter(p => p.state === "OPEN" && (p.branch === doc.branch || p.number === doc.number));
      const observed = sample.checkouts.filter(({ pr }) => pr && (pr.headRefName === doc.branch || pr.number === doc.number));
      const open = listed.length || observed.some(tree => tree.pr?.state === "OPEN");
      const recorded = final?.group === doc.group && ["draft", "open", "green"].includes(final.state);
      const sitter = offers.some(({ request: { target } }) => target.kind === "babysit" && target.id === doc.group);
      if (!sitter && (open || recorded || ["draft", "open", "green"].includes(doc.state))) {
        held.push({ kind: "babysit", spec, id: doc.group });
        const review = currentReview(spec, doc, listed, observed, inputs.base);
        if (review) reviews.push(review);
      }
    }
  }
  for (const { claim } of [...inputs.documents, ...(inputs.remoteDocuments ?? []).map(remote => remote.document)]) {
    const { spec } = claim;
    if (!layouts.has(spec) || !inScope(spec, scope)) continue;
    const group = prClaimGroup(claim.phase);
    held.push(group ? { kind: "babysit", spec, id: group } : { kind: "execute", spec, id: claim.phase });
  }
  return { ok: true, value: {
    run, otherRuns, held, reviews, questions, authorizedOffers, noLaunch: sample.noLaunch,
    states, layouts, ready: board.lanes.ready.filter(row => layouts.has(row.spec) && inScope(row.spec, scope)),
  } };
}

export function managedWorldReader(
  choices: readonly ManagedChoice[], read: ReadAuthority<ManagedWorldSample>,
): ManagedTickPorts["read"] {
  const pinned = structuredClone(choices);
  return async (sample, verify, request) => {
    const fresh = await read(sample, verify, request);
    if (!fresh.ok) return fresh;
    const world = worldOf(fresh.value, pinned);
    if (!world.ok) return world;
    const chosen = world.value.authorizedOffers.find(offer => isDeepStrictEqual(offer.request, request));
    const selection = chosen && { request: chosen.request, specOwner: chosen.owner, hold: chosen.hold };
    const { inputs, installations } = fresh.value;
    const observerSources = installations.filter(i =>
      inputs.snapshot.coverage.some(c => c.state === "complete" && sameSource(c.source, i.source))
    ).map(({ source, revision }) => ({ source, revision }));
    return { ok: true, value: { ...fresh.value, observation: fresh.value, world: world.value, selection, observerSources } };
  };
}
