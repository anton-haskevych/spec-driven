import { scopeOf } from "../../crew/crew-facts";
import { inScope } from "../../crew/scope";
import type { WorkKind } from "../../core/work-kind";
import { eligiblePicks, firstPicks, placedPicks, workKey, type Pick as Work } from "../../crew/pick";
import type { Placing } from "../../crew/rules/cloud-places";
import { occupies, type Crews, type CrewRun, type Worker } from "../../crew/rules/crews";
import { phasesHeldByQuestions } from "../../crew/rules/held-by-questions";
import { specLayout } from "../../pr/groups";
import { readySet } from "../../ready/ready-set";
import { readyRow, specFixture } from "../board-factories";
import { phaseEdges, phaseState } from "../factories";

export const PROJECT = "crm";

export interface Phase {
  spec: string;
  id: string;
  // Code phases of one PR group share a folder. Setup and checks have one each.
  group: string;
  work?: WorkKind;
  needs: string[];
  needsMerged?: string[];
  merged?: boolean;
  done: boolean;
  asked: boolean;
  // Edits a dead session left, whose they are and in which folder. A crew goes on with those of its worker, and a person's
  // wait for a person.
  edits: number;
  // Its file says cloud: false.
  offCloud?: true;
  editedBy?: { session: string; cwd: string; inPersonsTab: boolean };
}

const phase = (spec: string, id: string, group: string, ...needs: string[]): Phase => ({ spec, id, group, needs, done: false, asked: false, edits: 0 });

// Two specs that together want more than the six slots.
export const newPlan = (): Phase[] => ["alpha", "beta"].flatMap((spec) =>
  [phase(spec, "1", "A"), phase(spec, "2", "B"), phase(spec, "3", "C"), phase(spec, "4", "D"), phase(spec, "5", "E", "1"), phase(spec, "6", "A", "1", "2")]);

// A session that a person opened. A crew's old session is theirs too while it works in a tab they opened (`inPersonsTab`).
export const isPersons = (session = "") => /^(tab|own)\d/.test(session);
export const hasPersonsEdits = ({ edits, editedBy }: Phase) => edits > 0 && (isPersons(editedBy?.session) || editedBy?.inPersonsTab === true);
export const editsIn = (plan: readonly Phase[], cwd: string) => plan.filter(({ editedBy }) => editedBy?.cwd === cwd).reduce((sum, { edits }) => sum + edits, 0);

export const titleOf = ({ spec, id }: Pick<Phase, "spec" | "id">) => `${spec} execute ${id}`;
export const sitterTitle = (spec: string) => `${spec} babysit default`;
export const placeNameOf = ({ id, group, work }: Phase) => work === "setup" || work === "check" ? `work-${id}` : group;
// Written apart from the table that the crews ask.
export const isForCrews = ({ work = "code" }: Phase) => work !== "design" && work !== "ask";
export const folderOf = (plan: readonly Phase[], { spec, kind, target }: Pick<Worker, "spec" | "kind" | "target">) => {
  const phase = plan.find((each) => each.spec === spec && each.id === target);
  return `/trees/${spec}-${kind === "babysit" ? "final" : phase && placeNameOf(phase)}`;
};

// All that this crew could start now, asked the way the tick asks today. Cut to the slots, what waits for a person would
// keep the phases after it out.
export const wanted = (plan: readonly Phase[], crews: Crews, run: CrewRun): Work[] => firstPicks(queueOf(plan, crews, run), Infinity);

export function queueOf(plan: readonly Phase[], crews: Crews, run: CrewRun, places?: Placing): Iterator<Work, void> {
  const specs = new Map(["alpha", "beta"].map((spec) => [spec, specFixture(spec, { phases: plan.filter((each) => each.spec === spec).map(({ id, group, needs, needsMerged = [], merged = false, done, work = "code" }) =>
    phaseState({ id, done, merged, work, code: work === "code", edges: phaseEdges({ declared: true, pr: group, needs, needsMerged }) })) })]));
  const states = new Map([...specs].map(([spec, { state }]) => [spec, state]));
  const nodes = new Map([...specs].map(([spec, { node }]) => [spec, node]));
  const layouts = new Map([...states].map(([spec, state]) => [spec, specLayout(state, run.spec ? { cutFrom: "c0ffee", shipAlone: [] } : undefined)]));
  const held = phasesHeldByQuestions(plan.filter(({ asked }) => asked).map(({ spec, id }) => ({ spec, phase: id })), states);
  const scope = scopeOf({ run, crews }, layouts);
  const ready = [...states].flatMap(([spec, state]) => !inScope(spec, scope) ? [] : readySet(state, nodes).ready
    .filter(({ id }) => !held.has(`${spec}#${id}`)).map(({ id }) => readyRow({ spec, phase: id, target: { newWorktree: folderOf(plan, { spec, kind: "execute", target: id }).slice("/trees/".length) } })));
  const active = crews.workers.filter(worker => occupies(worker) && worker.kind === "execute")
    .map(w => ({ spec: w.spec, phase: w.target, cwd: w.cwd }));
  const busy = new Set(active.map(work => workKey(work, states, layouts)));
  const awaited = active.map(work => ({ ...work, reason: "still running" }));
  const board = { active, joined: new Set(states.keys()) };
  const offers = { ready, states, nodes, layouts, busy, awaited, unanswered: [], slots: 6, me: "anton", ...(!run.spec && { board }) };
  return places ? placedPicks(offers, places) : eligiblePicks(offers);
}
