import type { Result } from "../core/result";
import type { SendResult } from "../publish/save";
import type { CloseFacts } from "./facts";
import { stepsAfter, stepsBefore, tidies, type Step } from "./step-rules";
import { sendCommand, stillClaimed } from "./points";
import { closeVerdict, handedOff, type CloseVerdict } from "./verdict";

export interface Closing {
  // A whole new look each time. A text says why nothing can be asked here.
  look(): Promise<CloseFacts | string>;
  // Why the work in this folder isn't this session's any more.
  passedOn(facts: CloseFacts): string | undefined;
  // What this session still has of the spec.
  stillHeld(): Result<string[]>;
  run(step: Step, facts: CloseFacts): Promise<string | SendResult>;
}

export interface Finished {
  facts: CloseFacts;
  verdict: CloseVerdict;
  said: string[];
}

export async function finishWork(closing: Closing): Promise<Finished | string> {
  const said: string[] = [];
  let sendAt: number | undefined;
  const run = async (step: Step, facts: CloseFacts) => {
    const result = await closing.run(step, facts);
    const line = typeof result === "string" ? result : result.report;
    if (step === "send") {
      sendAt ??= said.length;
      said[sendAt] = line;
    } else said.push(line);
    return typeof result === "string" ? "sent" : result.kind;
  };
  const leave = async (facts: CloseFacts, verdict: CloseVerdict): Promise<Finished> => {
    for (const step of stepsAfter(facts)) await run(step, facts);
    return { facts, verdict, said };
  };

  let facts = await closing.look();
  let recovered = false;
  for (let round = 1; typeof facts !== "string" && round <= 2; round++) {
    const steps = stepsBefore(closeVerdict(facts).open).filter(step => round === 1 || (step === "send" && (sendAt === undefined || recovered)));
    for (const step of steps) {
      if (closing.passedOn(facts) !== undefined) break;
      const result = await run(step, facts);
      if (result === "stopped") return afterStop(await closing.look(), facts, said);
      recovered = result === "recovered";
    }
    const why = closing.passedOn(facts);
    if (why !== undefined) return leave(facts, { kind: "passed-on", why, worked: handedOff(facts), open: [] });
    if (steps.length === 0) break;
    facts = await closing.look();
  }
  if (typeof facts === "string") return facts;
  const verdict = closeVerdict(facts);
  if (verdict.kind !== "safe") return { facts, verdict, said };

  await run("give-back", facts);
  const held = closing.stillHeld();
  if (!held.ok || held.value.length > 0) return { facts, said, verdict: { kind: "blocked", open: [stillClaimed(held, facts), ...verdict.open] } };
  for (const step of tidies(facts)) await run(step, facts);
  return leave(facts, { ...verdict, worked: handedOff(facts) });
}

function afterStop(latest: CloseFacts | string, before: CloseFacts, said: string[]): Finished {
  const facts = typeof latest === "string" ? before : latest;
  const verdict = closeVerdict(facts);
  if (verdict.kind === "blocked") return { facts, verdict, said };
  const open = [{ code: "unfinished-save" as const, thing: "sending the work did not finish", next: sendCommand(facts) }, ...verdict.open];
  return { facts, verdict: { kind: "blocked", open }, said };
}
