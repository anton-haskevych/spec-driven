import { gitAt } from "../../core/git";
import type { Runner } from "../../core/run";
import { planHold } from "./continuation-plan";
import { previousDelivery, type DeliveryGap } from "../../plan/previous-delivery";
import { sourceProblem } from "../../plan/read-plans";
import { phaseFinished } from "../../core/spec-state";
import { openPark } from "../../core/park";
import { aboutOf } from "../../questions/question-doc";
import { prClaimId } from "../../claims/pr-claim";
import { phaseInFlightFile } from "../../core/in-flight";
import { phasesToShip, type HeadEvidence } from "../../plan/delivery-history";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { isFiledClosedPr } from "../../plan/pr-sync";
import { phaseDocDone } from "../../plan/state-source";
import { boardSpecOffered, inScope, type CrewScope, type CrewTerms } from "../../crew/scope";
import { deliveryGroups, groupDelivered } from "../../crew/completion";
import { unlandedReason, type UnlandedPhase } from "../../crew/landed-work";
import type { TickWorld } from "./tick-world";
import type { PrLookup } from "../../pr/gh";
import type { Worker } from "../../crew/rules/crews";

interface PendingDelivery {
  world: TickWorld;
  evidence?: HeadEvidence;
  run: CrewTerms;
  scope: CrewScope;
  // Who is on something now. Its delivery waits for them.
  assigned: readonly Pick<Worker, "kind" | "spec" | "target">[];
  unlanded: readonly UnlandedPhase[];
  lookup?(branch: string): PrLookup;
}

export function deliveryNotices({ world, evidence, run, scope, assigned, unlanded, lookup }: PendingDelivery) {
  const notices: string[] = [];
  const plans = world.plans?.published ?? world.plans;
  for (const [spec, layout] of world.layouts) {
    if (!inScope(spec, scope)) continue;
    const node = world.nodes?.get(spec);
    if (node && (!run.runner || !boardSpecOffered(node, run.runner))) continue;
    const plan = plans?.joined(spec);
    if (plan && (plans?.record.kind !== "read" || !plans.record.live)) continue;
    const release = plan?.spec.release;
    const prs = plans?.specPrs(spec), docs = prs?.docs;
    // No PR waits for these, only what needs them. Nobody is sent for one that a person's session left.
    for (const { phase, landed } of unlanded.filter((work) => work.spec === spec && layout.ownPlaces.has(work.phase)))
      if (landed.kind === "unfinished") notices.push(`Waiting to finish: ${spec} ${phase} · ${unlandedReason(spec, landed)}`);
    for (const { group, branch, phases, final } of deliveryGroups(layout)) {
      // A requested release speaks for the shared branch and its lanes, also while the merge has taken the branch away.
      if (release && !shipsAloneIn(plan.spec.specBranch ?? release.sealed, group)) continue;
      if (world.gap?.spec === spec && world.gap.groups.has(group)) continue;
      if (!phases.length || !phases.every(phaseFinished)) continue;
      const phase = (id?: string) => phases.some(p => p.id === id);
      const matches = (id?: string) => group.toLowerCase() === id?.toLowerCase();
      if (plan && phases.some(p => !plan.phases.some(d => d.id === p.id && phaseDocDone(d)))) continue;
      if (run.unanswered.some(q => q.spec === spec && phase(q.phase))
        || world.questions?.some(q => q.spec === spec && !q.answer && phase(aboutOf(q.about)?.phase))
        || plan?.questions?.some(q => !q.answer && phase(aboutOf(q.about)?.phase))
        || world.states.get(spec)?.inFlight?.some(n => openPark(n.text) && phases.some(p => phaseInFlightFile(p.id) === n.file))) continue;
      if (world.claims.some(h => h.claim.spec === spec && (phase(h.claim.phase)
        || h.claim.phase.toLowerCase() === prClaimId(group).toLowerCase()))) continue;
      if (assigned.some(({ kind, spec: on, target }) => on === spec && (kind === "execute" ? phase(target) : matches(target)))) continue;
      const waiting = unlanded.filter(work => work.spec === spec && phase(work.phase));
      if (waiting.length) {
        notices.push(...waiting.map(work => "Waiting for merge-back: " + spec + " " + work.phase + " · " + unlandedReason(spec, work.landed)));
        continue;
      }
      const doc = docs?.find(p => p.group === group && p.branch === branch);
      if (groupDelivered(doc, phases, { plan, prs, evidence, rows: world.prs ?? [] })) continue;
      if (doc?.state === "merged") {
        const shared = group !== DEFAULT_PR_GROUP && docs?.some(p => p.group === DEFAULT_PR_GROUP && p.number === doc.number);
        const left = phasesToShip(phases, plan, prs, evidence).map(p => p.id).join(", ");
        notices.push(shared ? spec + " " + group + " · PR #" + doc.number + " did not carry all of phase " + left + ". Next: crew continue --spec " + spec
          : "PR group ready: " + spec + " " + group + " → the PR moment, for what PR #" + doc.number + " did not carry of phase " + left);
        continue;
      }
      const existing = world.prs?.find(p => p.branch === branch && p.state === "OPEN");
      const found = existing ? undefined : lookup?.(branch);
      const seen = found?.kind === "found" && isFiledClosedPr(docs, found.view) ? undefined : found;
      if (seen?.kind === "failed") notices.push(spec + " " + group + " held · " + seen.reason);
      else if (existing || seen?.kind === "found" || doc?.number) {
        const number = existing?.number ?? (seen?.kind === "found" ? seen.view.number : doc?.number);
        notices.push(spec + " " + group + " · reconcile PR #" + number + " before scheduling delivery");
      } else notices.push(final ? "PR moment: " + spec + " final PR"
        : "PR group ready: " + spec + " " + group + " → the PR moment");
    }
  }
  return notices;
}

export function checkPreviousDelivery<T extends TickWorld>(world: T, run: CrewTerms, root: string, runner: Runner): T & { gap?: DeliveryGap } {
  const { spec } = run;
  const plans = world.plans?.published ?? world.plans;
  if (!spec || !run.runner || run.state !== "running" || plans?.record.kind !== "read" || !plans.record.live) return world;
  const node = world.nodes?.get(spec);
  if (node && !boardSpecOffered(node, run.runner)) return world;
  const plan = plans.joined(spec);
  if (!plan || plan.spec.release || plan.spec.specBranch || planHold(plan, run.runner) || sourceProblem(root, plans, spec)) return world;
  return { ...world, ...previousDelivery(gitAt(root, runner), plans, spec) };
}

export function continuationNotice({ spec, number, verifiedLayout, groups }: DeliveryGap) {
  const reason = verifiedLayout ? "check the next shared branch" : "cannot verify the previous layout here";
  return spec + " · PR #" + number + " merged, " + reason + " for " + [...groups].join(", ") + " before changing the plan. Next: crew continue --spec " + spec;
}
