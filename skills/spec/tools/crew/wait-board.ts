import { isOffered } from "../core/people";
import { hasFinishedStatus } from "../graph/nodes";
import type { WatchScope } from "./wait-scope";
import { CLAIM_REFS } from "../claims/remote-payload";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { planSourceOf, type PlanSource } from "../plan/read-plans";
import { phaseMerged } from "../plan/delivery-history";
import { completePlan, phaseDocDone } from "../plan/state-source";
import { questionsFolder, specDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { directRecordTip, gitRecordPort } from "../record/ref";
import { readRecordSnapshot, recordLayout } from "../record/view";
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

export function advertisement(git: Git) {
  const result = git.out(["ls-remote", "--refs", "origin", RECORD_REF, CLAIM_REFS + "/*"], NETWORK);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export function originSample(value: string, specs: ReadonlySet<string>) {
  const claims: Facts = new Map();
  let tip: string | undefined;
  for (const row of value ? value.split("\n") : []) {
    const [sha, ref, extra] = row.split("\t");
    if (!sha || !validClaimSha(sha) || !ref || extra !== undefined) throw Error("invalid origin advertisement");
    if (ref === RECORD_REF && !tip) { tip = sha; continue; }
    const [, , name, phase, rest] = ref.split("/");
    if (!ref.startsWith(CLAIM_REFS + "/") || !name || !phase || rest !== undefined) throw Error("invalid origin claim");
    if (specs.has(name)) claims.set(name + " " + phase + " remote ownership", sha);
  }
  return { tip, claims };
}

// Never update the tracking ref or replay local writes. Only a changed tip needs document reads.
export function boardReader(git: Git, scope: WatchScope) {
  let tracking: string | undefined;
  let previous: string | undefined;
  let cached: Facts = new Map();
  function sample(tip: string | undefined, remote: boolean) {
    if (!tip) return new Map<string, string>();
    if (tip === previous) return cached;
    if (remote && tracking !== tip) {
      const fetched = git.out(["fetch", "-q", "--refmap=", "--no-write-fetch-head", "--no-prune",
        "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin", RECORD_REF], NETWORK);
      if (!fetched.ok) throw Error(fetched.reason);
    }
    const port = gitRecordPort(git);
    if (!port) throw Error("board reader unavailable");
    const snapshot = readRecordSnapshot({
      blobIdsByPath(sha) {
        const ids = port.blobIdsByPath(sha);
        if (!ids.ok) return ids;
        for (const path of ids.value.keys()) {
          const [folder, name] = path.split("/");
          if (path !== META_PATH && !(folder === "specs" && name && (scope.boardRunner || scope.specs.has(name) || scope.producers.has(name)))) ids.value.delete(path);
        }
        return ids;
      },
      readBlobs: port.readBlobs,
    }, tip);
    if (!snapshot.ok) throw Error(snapshot.reason);
    const layout = recordLayout(snapshot.value);
    if (snapshot.value.version(META_PATH) && (!layout || layout > RECORD_LAYOUT)) throw Error("unreadable board layout");
    cached = boardFacts(planSourceOf({ kind: "read", view: snapshot.value, live: remote }), scope);
    previous = tip;
    return cached;
  }
  return {
    local() {
      const tip = directRecordTip(git);
      if (!tip) throw Error("cannot verify local board tip");
      const sha = tip.kind === "at" ? tip.sha : undefined;
      if (sha === tracking) return;
      const facts = sample(sha, false);
      tracking = sha;
      return facts;
    },
    remote: (tip?: string) => sample(tip, true),
  };
}
