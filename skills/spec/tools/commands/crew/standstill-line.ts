import { phaseFinished } from "../../core/spec-state";
import { rowKey, splitKey } from "../../core/row-key";
import { askedPhases } from "../../crew/asked-phases";
import { termsOf } from "../../crew/crew-facts";
import type { UnlandedPhase } from "../../crew/landed-work";
import { phasesHeldByQuestions } from "../../crew/rules/held-by-questions";
import { inScope } from "../../crew/scope";
import { phasesToShip } from "../../plan/delivery-history";
import type { Decided } from "./crew-board";
import { releaseIn } from "./tick-release";
import type { TickWorld } from "./tick-world";

const LONGEST_QUESTION = 100;

// What the overseer of a crew that stands still can do next. `explained`: other lines say already why work waits.
export function standstillLine(decided: Decided, explained: boolean): string {
  const { facts: { run: { spec } }, world, others } = decided;
  const parts = ["Nobody is at work and nothing new starts", ...questionsIn(decided)];
  const finished = spec === undefined ? [] : finishedInNoPr(spec, world, others.unlanded);
  if (finished.length) parts.push(`Finished and not released: phase ${finished.join(", ")}. Shipping that now is the user's decision (crew release --spec ${spec})`);
  if (releaseIn(world, spec)) parts.push(`The release of ${spec} goes first. crew tick says what it waits for`);
  else if (!explained && parts.length === 1) parts.push(`To see why: ${spec === undefined ? "crew board --for me" : `ready ${spec} --order`}`);
  return parts.join(". ") + ".";
}

function questionsIn({ facts, world, scope, questions }: Decided): string[] {
  const own = facts.questions.filter(({ answer }) => answer === undefined).map(({ number, spec, phase, text }) => `crew question ${number}${spec ? ` on ${nameOf({ spec, ...(phase && { phase }) })}` : ""} "${inShort(text)}"`);
  const onBoard = questions.map(({ id, spec, kind }) => `${id} of ${spec}${kind === "gate" ? " (approval)" : ""}`);
  const held = [...phasesHeldByQuestions(askedPhases(termsOf(facts), questions), world.states)].map(splitKey).filter(({ spec }) => inScope(spec, scope));
  return [...own.length + onBoard.length ? [`Waiting for an answer: ${[...own, ...onBoard].join("; ")}`] : [], ...held.length ? [`Held by that: ${held.map(nameOf).join(", ")}`] : []];
}

const nameOf = ({ spec, phase }: { spec: string; phase?: string }) => phase === undefined ? spec : `${spec} ${phase}`;

function inShort(text: string): string {
  const line = text.trim().replace(/\s+/g, " ");
  return line.length > LONGEST_QUESTION ? line.slice(0, LONGEST_QUESTION) + "…" : line;
}

// With everything done the PR moment has a line of its own.
function finishedInNoPr(spec: string, world: TickWorld, unlanded: readonly UnlandedPhase[]): string[] {
  const plans = world.plans?.published ?? world.plans;
  const plan = plans?.joined(spec);
  const phases = world.layouts.get(spec)?.finalPr?.phases ?? [];
  const missing = new Set(unlanded.map(rowKey));
  if (!plan || plan.spec.release || phases.every(({ done }) => done)) return [];
  const finished = phases.filter((phase) => phase.code && phaseFinished(phase) && !missing.has(rowKey({ spec, phase: phase.id })));
  return phasesToShip(finished, plan, plans?.specPrs(spec)).map(({ id }) => id);
}
