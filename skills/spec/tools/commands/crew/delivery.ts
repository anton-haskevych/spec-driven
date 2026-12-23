import { openPark } from "../../core/park";
import { aboutOf } from "../../questions/question-doc";
import { prClaimId } from "../../claims/pr-claim";
import { parseLaunchTitle } from "../../launch/title";
import { phaseInFlightFile } from "../../core/in-flight";
import { phasesToShip } from "../../plan/delivery-history";
import { DEFAULT_PR_GROUP } from "../../plan/docs/default-pr-group";
import { shipsAloneIn } from "../../plan/docs/spec-branch-rules";
import { isFiledClosedPr } from "../../plan/pr-sync";
import { phaseDocDone } from "../../plan/state-source";
import type { RunFile } from "../../crew/run-state";
import { boardSpecOffered, inScope, type CrewScope } from "../../crew/scope";
import { deliveryGroups, groupDelivered } from "../../crew/completion";
import { unlandedReason, type UnlandedPhase } from "../../crew/landed-work";
import type { TickWorld } from "./tick";
import type { PrLookup } from "../../pr/gh";
import type { LaunchedEntry } from "../../crew/run-state";
import type { WorkerReservation } from "../../crew/worker-ownership";

interface PendingDelivery {
  world: TickWorld;
  run: RunFile;
  scope: CrewScope;
  remaining: readonly LaunchedEntry[];
  pending: readonly WorkerReservation["target"][];
  unlanded: readonly UnlandedPhase[];
  lookup?(branch: string): PrLookup;
}

export function deliveryNotices({ world, run, scope, remaining, pending, unlanded, lookup }: PendingDelivery) {
  const notices: string[] = [];
  const plans = world.plans?.published ?? world.plans;
  for (const [spec, layout] of world.layouts) {
    if (!inScope(spec, scope)) continue;
    const node = world.nodes?.get(spec);
    if (node && (!run.runner || !boardSpecOffered(node, run.runner))) continue;
    const plan = plans?.joined(spec);
    if (plan && (plans?.record.kind !== "read" || !plans.record.live)) continue;
    const release = plan?.spec.release;
    for (const { group, branch, phases, final } of deliveryGroups(layout)) {
      // A requested release speaks for the shared branch and its lanes, also while the merge has taken the branch away.
      if (release && !shipsAloneIn(plan.spec.specBranch ?? release.sealed, group)) continue;
      if (!phases.length || phases.some(p => !p.done || p.pendingPush)) continue;
      const phase = (id?: string) => phases.some(p => p.id === id);
      const matches = (id?: string) => group.toLowerCase() === id?.toLowerCase();
      if (plan && phases.some(p => !plan.phases.some(d => d.id === p.id && phaseDocDone(d)))) continue;
      if (run.unanswered.some(q => q.spec === spec && phase(q.phase))
        || world.questions?.some(q => q.spec === spec && !q.answer && phase(aboutOf(q.about)?.phase))
        || plan?.questions?.some(q => !q.answer && phase(aboutOf(q.about)?.phase))
        || world.states.get(spec)?.inFlight?.some(n => openPark(n.text) && phases.some(p => phaseInFlightFile(p.id) === n.file))) continue;
      if (world.claims.some(h => h.claim.spec === spec && (phase(h.claim.phase)
        || h.claim.phase.toLowerCase() === prClaimId(group).toLowerCase()))) continue;
      if (pending.some(t => t.spec === spec && (t.kind === "execute" ? phase(t.id) : matches(t.id)))) continue;
      if (remaining.some(e => {
        const t = parseLaunchTitle(e.title);
        return t?.spec === spec && (t.sub === "execute" ? phase(t.phase) : matches(t.group));
      })) continue;
      const waiting = unlanded.filter(work => work.spec === spec && phase(work.phase));
      if (waiting.length) {
        notices.push(...waiting.map(work => "Waiting for merge-back: " + spec + " " + work.phase + " · " + unlandedReason(spec, work.landed)));
        continue;
      }
      const docs = plans?.prs(spec);
      const doc = docs?.find(p => p.group === group && p.branch === branch);
      if (groupDelivered(doc, phases, { plan, docs, rows: world.prs ?? [] })) continue;
      if (doc?.state === "merged") {
        const shared = group !== DEFAULT_PR_GROUP && docs?.some(p => p.group === DEFAULT_PR_GROUP && p.number === doc.number);
        const left = phasesToShip(phases, plan, docs).map(p => p.id).join(", ");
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
