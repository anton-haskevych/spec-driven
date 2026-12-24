import type { SpecLayout } from "../pr/groups";
import { instructionsOf } from "./overseer/instruction-store";
import type { ProjectCrews } from "./project-crews";
import type { CrewQuestion, CrewRun, Crews } from "./rules/crews";
import type { Instruction } from "./rules/instructions";
import { notesOf, questionsOf, type RunNotes } from "./run-notes";
import { boardScope, type CrewScope, type CrewTerms } from "./scope";

// One crew as its rows describe it, for everything that decides whether a phase may start.

export interface CrewFacts {
  run: CrewRun;
  crews: Crews;
  notes: RunNotes;
  questions: readonly CrewQuestion[];
  // What the person told it.
  instructions: readonly Instruction[];
}

export function factsOf({ hub, store }: Pick<ProjectCrews, "hub" | "store">, id: string, crews: Crews = store.read()): CrewFacts {
  const run = crews.runs.find((each) => each.id === id);
  if (!run) throw Error("this crew doesn't exist");
  const notes = notesOf(hub, id), questions = questionsOf(hub, id), instructions = instructionsOf(hub, id);
  if (!notes.ok) throw Error(notes.reason);
  if (!questions.ok) throw Error(questions.reason);
  if (!instructions.ok) throw Error(instructions.reason);
  return { run, crews, notes: notes.value, questions: questions.value, instructions: instructions.value };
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
