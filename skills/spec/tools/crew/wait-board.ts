import { isOffered } from "../core/people";
import { hasFinishedStatus } from "../graph/nodes";
import type { WatchScope } from "./wait-scope";
import type { PlanSource } from "../plan/read-plans";
import { phaseMerged } from "../plan/delivery-history";
import { completePlan, phaseDocDone } from "../plan/state-source";
import { questionsFolder, specDocPath } from "../plan/kinds";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";

export function boardFacts(plans: PlanSource, scope: WatchScope): Facts {
  const facts: Facts = new Map();
  if (plans.record.kind !== "read") return facts;
  const { view } = plans.record;
  const paths = view.paths();
  const names = new Set([...scope.specs, ...scope.producers.keys()]);
  if (scope.boardRunner) for (const path of paths) {
    const name = path.split("/")[1];
    if (!name || path !== specDocPath(name) || names.has(name) || scope.excluded.has(name)) continue;
    const doc = plans.joined(name)?.spec;
    if (doc && !doc.specBranch && !doc.stale && doc.status !== "paused" && !hasFinishedStatus(doc)
      && isOffered(doc.owner, scope.boardRunner)) names.add(name);
  }
  for (const name of names) {
    const plan = plans.joined(name);
    if (!plan && !view.version(specDocPath(name))) continue;
    if (!plan || !completePlan(plan, name)
      || paths.filter(p => p.startsWith(questionsFolder(name))).length !== (plan.questions?.length ?? 0)) {
      facts.set(name + " incomplete plan", digest(paths.filter(p => p.startsWith("specs/" + name + "/")).map(view.version)));
      continue;
    }
    const { planVersion, status, owner, ship } = plan.spec;
    // A push onto the branch changes nothing a worker could be started for.
    const specBranch = plan.spec.specBranch && { ...plan.spec.specBranch, pushes: undefined };
    const required = scope.producers.get(name);
    if (required) {
      facts.set(name + " dependency", digest([status, plan.phases.filter(p => required.has("*") || required.has(p.id)).map(p => [p.id, p.retired])]));
      for (const phase of plan.phases) if ((required.has("*") || required.has(phase.id)) && phaseDocDone(phase))
        facts.set(name + " " + phase.id + " complete", digest(phase.deployed ?? true));
      for (const phase of plan.phases) if (phase.code && (required.has("*") || required.has(phase.id)) && phaseMerged(phase))
        facts.set(name + " " + phase.id + " merge", "verified");
      continue;
    }
    for (const q of plan.questions ?? []) {
      facts.set(name + " " + q.id + " question", digest([q.kind, q.about, q.question, q.recommend, q.answer?.by, q.answer?.text]));
    }
    // The PR's own worker moves the head all the time. Who asked, what is sealed and which PR it is are news.
    const { release } = plan.spec;
    if (release) facts.set(name + " release", digest([release.id, release.finish, release.sealed && [release.sealed.head, release.sealed.phases], release.pr]));
    facts.set(name + " plan", digest([planVersion, status, owner, ship, plan.spec.stale, specBranch]));
    for (const phase of plan.phases) {
      if (phase.retired) continue;
      const key = name + " " + phase.id;
      if (phase.handoff) facts.set(key + " handoff", digest([phase.handoff.note, phase.handoff.actor, phase.handoff.by]));
      if (phase.parks?.length) facts.set(key + " decision", digest(phase.parks.map(p => [p.question, p.answer?.text])));
      if (phase.tasks.some(t => t.unpushed)) facts.set(key + " pending push", digest(phase.tasks.filter(t => t.unpushed).map(t => t.id)));
      if (phaseDocDone(phase)) facts.set(key + " complete", digest(phase.deployed ?? true));
      if (phase.code && phaseMerged(phase)) facts.set(key + " merge", "verified");
    }
    for (const pr of plans.prs(name) ?? []) {
      if (pr.state !== "not-opened") facts.set(name + " PR " + pr.group, digest([pr.number, pr.state, pr.headRefOid]));
    }
  }
  return facts;
}
