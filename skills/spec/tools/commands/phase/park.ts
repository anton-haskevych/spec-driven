import { isoTimestamp } from "../../core/schedule";
import { renderWritten } from "../../plan/phase-writer";
import { parseFlags } from "../../phases/args";
import type { PhaseContext } from "./context";

export const PARK_USAGE = 'phase park <spec> <phase> "<question>" [--recommend "<answer>"]';
export const UNPARK_USAGE = 'phase unpark <spec> <phase> "<answer>" [--as-overseer]';

export function phasePark(context: PhaseContext, args: readonly string[]): string | Promise<string> {
  const parsed = parseFlags(args, { recommend: { type: "string" } });
  const [specName, phase, question] = parsed?.positionals ?? [];
  if (!parsed || !specName || !phase || !question?.trim()) return `usage: ${PARK_USAGE}`;
  const writer = context.writerFor(specName);
  if (typeof writer === "string") return `phase park: ${writer}`;
  const at = isoTimestamp(context.deps.now());
  return renderWritten("park", writer.park({ phase, question, recommend: parsed.values.recommend, at }));
}

export function phaseUnpark(context: PhaseContext, args: readonly string[]): string | Promise<string> {
  const parsed = parseFlags(args, { "as-overseer": { type: "boolean" } });
  const [specName, phase, answer] = parsed?.positionals ?? [];
  if (!parsed || !specName || !phase || !answer?.trim()) return `usage: ${UNPARK_USAGE}`;
  const writer = context.writerFor(specName);
  if (typeof writer === "string") return `phase unpark: ${writer}`;
  return renderWritten("unpark", writer.unpark({ phase, answer, asOverseer: parsed.values["as-overseer"] === true, at: isoTimestamp(context.deps.now()) }));
}
