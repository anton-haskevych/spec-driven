import { phaseInFlightFile } from "../../core/in-flight";
import { worksApart } from "../../core/work-kind";
import { TRIES } from "../../crew/attempts";
import type { ClosedWork } from "../../crew/closed-work";
import { stoppedWork } from "../../crew/work-left";
import { worldOf } from "../../crew/world-of-worker";
import type { Pick as Work } from "../../crew/pick";
import type { Worker } from "../../crew/rules/crews";
import type { TickWorld } from "./tick-world";

// What an overseer reads about a phase that its crew doesn't start again.

type Plans = Pick<TickWorld, "plans" | "states" | "layouts">;

const LONGEST_NOTE = 1000;

export function noProgress(world: Plans, work: Work, last: Worker | undefined, words?: string, first = ""): string {
  const { spec, phase } = work, said = words && onOneLine(words), note = last?.launch && worksApart(last.launch) ? noteOf(world, work, last) : undefined;
  return `No progress: ${spec} execute ${phase} · ${TRIES} tries ended ${whatIsMissing(last)}. Not trying again.`
    + (note ? ` Its note says: "${note}".` : "") + (said ? ` Last words: "${said}".` : "") + ` Next: ${first}crew launch execute ${spec} ${phase} --note "<what to change>"`;
}

// A crew of one spec ends although these are open, and then no tick speaks of them again.
export const stoppedAtTheEnd = (spec: string, world: Plans & Pick<TickWorld, "nodes">, closed: ClosedWork): string[] =>
  stoppedWork(spec, world, closed).map((work) => noProgress(world, work, closed.last(work), undefined, `crew start --spec ${spec}, then `));

// What the last worker of each phase that is not started again said.
export async function wordsOfStopped({ ready }: TickWorld, closed: ClosedWork, wordsOf: (worker: Worker) => Promise<string | undefined>): Promise<Map<Worker, string>> {
  const words = new Map<Worker, string>();
  for (const { spec, phase } of ready) {
    const last = phase !== undefined && closed.stopped({ spec, phase }) ? closed.last({ spec, phase }) : undefined;
    const said = last && await wordsOf(last);
    if (last && said) words.set(last, said);
  }
  return words;
}

function whatIsMissing(last: Worker | undefined): string {
  if (!last?.launch || !worksApart(last.launch)) return "with no new commit or task";
  return last.launch.mergeBack ? "before its finished work was on origin" : "without a finished task";
}

function noteOf(world: Plans, { spec, phase }: Work, { cwd }: Worker): string | undefined {
  const plan = world.plans?.joined(spec);
  const text = plan ? plan.phases.find(({ id }) => id === phase)?.handoff?.note
    : worldOf(world, spec, cwd).states.get(spec)?.inFlight?.find(({ file }) => file === phaseInFlightFile(phase))?.text;
  const note = text && onOneLine(text);
  return note && note.length > LONGEST_NOTE ? `${note.slice(0, LONGEST_NOTE)}… (all of it: context status ${spec})` : note;
}

const onOneLine = (text: string) => text.trim().replace(/\s+/g, " ");
