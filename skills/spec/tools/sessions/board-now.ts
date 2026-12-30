import type { Database } from "bun:sqlite";
import { digest } from "../core/digest";
import { parseFrontmatter } from "../core/frontmatter";
import { phasesInRef } from "../core/phase-ref";
import { neededWork, type NeededWork } from "../graph/needed-work";
import { parseRelations } from "../graph/relations";
import { phaseMerged } from "../plan/delivery-history";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { questionsOn } from "../questions/on-phase";
import { viewOfTexts } from "../record/view";
import { phaseShapes } from "../plan/plan-diff";
import type { PhaseHeard, Progress } from "./heard-phases";
import type { Heard, Listener, Now, SpecHeard } from "./news-rules";

// How things stand for a listener, by what the remote confirmed.
export function boardNow(db: Database, project: string, { spec, phase }: Listener): Now {
  const plan = planOf(db, project, spec);
  const waitsFor = neededWork(spec, relationsOf(db, project, spec), plan?.phases.filter((doc) => !doc.retired).map((doc) => ({ id: doc.id, done: phaseDocDone(doc), edges: doc })) ?? []);
  const others = [...new Set(waitsFor.map((need) => need.spec))].filter((name) => name !== spec).flatMap((name) => planOf(db, project, name) ?? []);
  const holder = phase === undefined ? undefined : holderOf(db, project, spec, phase);
  const specs: Heard["specs"] = Object.fromEntries([...plan ? [[spec, specHeard(plan)] as const] : [], ...others.map((other) => [other.spec.name, onlyNeeded(specHeard(other), waitsFor.filter((need) => need.spec === other.spec.name))] as const)]);
  const plans = new Map([...plan ? [plan] : [], ...others].map((each) => [each.spec.name, each]));
  return {
    heard: { specs, ...(holder && { holder: holder.session, holderMachine: holder.machine }) }, waitsFor, ...(holder && { holder }),
    words(name, id) {
      const at = plans.get(name), answer = at?.questions?.find((question) => question.id === id)?.answer;
      return answer ?? at?.phases.flatMap(({ tasks }) => tasks).find((task) => task.id === id);
    },
    quote(name, id, what) {
      const { outcome, retired } = plans.get(name)?.phases.find((phase) => phase.id === id) ?? {};
      if (what === "outcome") return outcome;
      return retired && retired.reason + (retired.replacedBy === undefined ? "" : `, replaced by ${retired.replacedBy}`);
    },
  };
}

function planOf(db: Database, project: string, spec: string): JoinedPlan | undefined {
  const rows = db.query<{ path: string; body: string }, [string, string, string]>("SELECT path, body FROM documents WHERE project = ? AND path >= ? AND path < ?").all(project, `specs/${spec}/`, `specs/${spec}0`);
  return rows.length ? readWritablePlan(viewOfTexts(new Map(rows.map(({ path, body }) => [path, body])), { kind: "absent" }), spec) : undefined;
}

// What a whole spec needs is in its CLAUDE.md, on the board or not.
function relationsOf(db: Database, project: string, spec: string) {
  const text = db.query<{ body: string | null }, [string, string]>("SELECT body FROM main_documents WHERE project = ? AND path LIKE '%docs/specs/' || ? || '/CLAUDE.md' LIMIT 1").get(project, spec)?.body;
  const front = text ? parseFrontmatter(text) : undefined;
  return front?.kind === "ok" ? parseRelations(front.data) : [];
}

function holderOf(db: Database, project: string, spec: string, phase: string): Now["holder"] {
  const row = db.query<{ session: string; machine: string; person: string; takenAt: string }, [string, string, string]>("SELECT session, machine, person, taken_at AS takenAt FROM claims_now WHERE project = ? AND spec = ? AND phase = ?").get(project, spec, phase);
  return row ? { session: row.session, machine: row.machine, person: row.person, at: whenTaken(new Date(row.takenAt), new Date()) } : undefined;
}

const whenTaken = (at: Date, now: Date) => `${at.toDateString() === now.toDateString() ? "" : `on ${at.toLocaleDateString("en", { month: "long", day: "numeric" })} `}at ${at.toTimeString().slice(0, 5)}`;

function specHeard(plan: JoinedPlan): SpecHeard {
  const { status, stale } = plan.spec;
  return { ...(status !== undefined && { status }), ...(stale !== undefined && { stale }), phases: Object.fromEntries(plan.phases.filter((doc) => !doc.retired).map((doc) => [doc.id, phaseHeard(plan, doc)])) };
}

const mark = (text: string) => digest(text).slice(0, 12);

function phaseHeard(plan: JoinedPlan, doc: PhaseDoc): PhaseHeard {
  const { id: _id, pr: _pr, tasks: _tasks, ...details } = phaseShapes({ phases: [doc] })[0]!;
  return {
    ...(doc.pr !== undefined && { pr: doc.pr }), needs: [...doc.needs, ...doc.needsMerged ?? [], ...doc.needsDeployed ?? []],
    tasks: Object.fromEntries(doc.tasks.map(({ id, text }) => [id, mark(text)])),
    answers: Object.fromEntries(questionsOn(plan, doc.id).flatMap(({ id, answer }) => answer ? [[id, mark(answer.text)]] : [])),
    progress: progressOf(doc), ...(!doc.code && { isTask: true as const }),
    details: { ...details, outcome: mark(doc.outcome) },
  };
}

function progressOf(doc: PhaseDoc): Progress {
  if (doc.deployed !== undefined) return "deployed";
  if (phaseMerged(doc)) return "on main";
  return phaseDocDone(doc) ? "finished" : "open";
}

function onlyNeeded(heard: SpecHeard, needs: readonly NeededWork[]): SpecHeard {
  if (needs.some(({ phases }) => phases === undefined)) return heard;
  const ids = needs.flatMap(({ phases }) => phasesInRef(phases!, Object.keys(heard.phases)));
  return { ...heard, phases: Object.fromEntries(Object.entries(heard.phases).filter(([id]) => ids.includes(id))) };
}
