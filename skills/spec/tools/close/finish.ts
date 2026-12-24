import type { Result } from "../core/result";
import type { CloseFacts } from "./facts";
import { stepsAfter, stepsBefore, tidies, type Step } from "./step-rules";
import { stillClaimed } from "./points";
import { closeVerdict, handedOff, type CloseVerdict } from "./verdict";

export interface Closing {
  // A whole new look each time. A text says why nothing can be asked here.
  look(): Promise<CloseFacts | string>;
  // Why the work in this folder isn't this session's any more.
  passedOn(facts: CloseFacts): string | undefined;
  // What this session still has of the spec.
  stillHeld(): Result<string[]>;
  // Answers with what the step said. Whether it worked is read from the facts.
  run(step: Step, facts: CloseFacts): Promise<string>;
}

export interface Finished {
  facts: CloseFacts;
  verdict: CloseVerdict;
  said: string[];
}

// What a command that died had begun is finished first, and what came after it goes in the second round.
const ROUNDS = 2;

export async function finishWork(closing: Closing): Promise<Finished | string> {
  const said: string[] = [];
  const leave = async (facts: CloseFacts, verdict: CloseVerdict): Promise<Finished> => {
    for (const step of stepsAfter(facts)) said.push(await closing.run(step, facts));
    return { facts, verdict, said };
  };

  let facts = await closing.look();
  for (let round = 1; typeof facts !== "string"; round++) {
    const { kind, open } = closeVerdict(facts), needed = round <= ROUNDS ? stepsBefore(open) : [], goesOn = needed.length > 0 || kind === "safe";
    const steps = [...needed, ...round === 1 && goesOn ? tidies(facts) : []];
    for (const step of steps) if (closing.passedOn(facts) === undefined) said.push(await closing.run(step, facts));
    const why = closing.passedOn(facts);
    if (why !== undefined) return leave(facts, { kind: "passed-on", why, worked: handedOff(facts), open: [] });
    if (steps.length === 0) break;
    facts = await closing.look();
  }
  if (typeof facts === "string") return facts;
  const verdict = closeVerdict(facts);
  if (verdict.kind !== "safe") return { facts, verdict, said };

  said.push(await closing.run("give-back", facts));
  const held = closing.stillHeld();
  if (!held.ok || held.value.length > 0) return { facts, said, verdict: { kind: "blocked", open: [stillClaimed(held, facts), ...verdict.open] } };
  return leave(facts, { ...verdict, worked: handedOff(facts) });
}
