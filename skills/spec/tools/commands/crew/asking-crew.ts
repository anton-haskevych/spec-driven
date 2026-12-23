import { closedWork } from "../../crew/closed-work";
import { scopeOf, termsOf, type CrewFacts } from "../../crew/crew-facts";
import { uninspected, type Inspection } from "../../crew/plan-inspection";
import type { AskingCrew } from "./start-check";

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
