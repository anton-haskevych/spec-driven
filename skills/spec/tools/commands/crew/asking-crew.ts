import { closedWork } from "../../crew/closed-work";
import { uninspected, type Inspection } from "../../crew/plan-inspection";
import type { ProjectCrews } from "../../crew/project-crews";
import type { Crews, CrewQuestion, CrewRun } from "../../crew/rules/crews";
import { notesOf, questionsOf, type RunNotes } from "../../crew/run-notes";
import { boardScope, type CrewScope, type CrewTerms } from "../../crew/scope";
import type { SpecLayout } from "../../pr/groups";
import type { AskingCrew } from "./start-check";

// One crew as its rows describe it, for everything that decides whether a phase may start.

export interface CrewFacts {
  run: CrewRun;
  crews: Crews;
  notes: RunNotes;
  questions: readonly CrewQuestion[];
}

export function factsOf({ hub, store }: Pick<ProjectCrews, "hub" | "store">, id: string, crews: Crews = store.read()): CrewFacts {
  const run = crews.runs.find((each) => each.id === id);
  if (!run) throw Error("this crew doesn't exist");
  const notes = notesOf(hub, id), questions = questionsOf(hub, id);
  if (!notes.ok) throw Error(notes.reason);
  if (!questions.ok) throw Error(questions.reason);
  return { run, crews, notes: notes.value, questions: questions.value };
}

export function termsOf({ run: { spec, runner, state }, questions }: Pick<CrewFacts, "run" | "questions">): CrewTerms {
  const unanswered = questions.flatMap(({ spec: on, phase, answer }) => answer === undefined && on !== undefined && phase !== undefined ? [{ spec: on, phase }] : []);
  return { ...(spec !== undefined && { spec }), runner, state, unanswered };
}

// The crews of single specs in the same clone. The crew of the whole board leaves their specs alone.
export const specCrewsBeside = ({ runs }: Pick<Crews, "runs">, { commonDir }: Pick<CrewRun, "commonDir">): CrewRun[] =>
  runs.filter((run) => run.commonDir === commonDir && run.spec !== undefined && run.state !== "finished");

export const scopeOf = ({ run, crews }: Pick<CrewFacts, "run" | "crews">, layouts: ReadonlyMap<string, SpecLayout>): CrewScope =>
  run.spec === undefined ? boardScope(specCrewsBeside(crews, run), layouts) : { spec: run.spec };

export const inspectionOf = ({ run, notes }: Pick<CrewFacts, "run" | "notes">): Inspection => ({ reader: run.overseer ?? "", ...(notes.plan !== undefined && { note: notes.plan }) });

export function askingCrew(facts: CrewFacts): AskingCrew {
  const { run, crews, questions } = facts;
  const workers = crews.workers.filter(({ project }) => project === run.project);
  return {
    run: termsOf(facts),
    scope: (world) => scopeOf(facts, world.layouts),
    unread: (world) => run.spec === undefined ? [] : uninspected(inspectionOf(facts), world, run.spec),
    stoodDown: closedWork({ ok: true, value: workers }, []).stoodDown,
    sentFor: (marker) => workers.some(({ launch }) => launch?.review?.includes(marker)),
    passesOnAnswer: ({ spec, phase }, text, notes) => questions.some((asked) => asked.spec === spec && asked.phase === phase && asked.text === text
      && asked.answer !== undefined && notes.some((note) => note.includes(asked.answer!))),
  };
}
