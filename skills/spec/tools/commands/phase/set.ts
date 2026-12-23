import { renderWritten } from "../../plan/phase-writer";
import { parsePhaseSet } from "../../phases/args";
import type { PhaseContext } from "./context";

export { SET_USAGE } from "../../phases/args";

export function phaseSet(context: PhaseContext, args: readonly string[]): string | Promise<string> {
  const parsed = parsePhaseSet(args);
  if (typeof parsed === "string") return parsed;
  const { specName, phase, fields } = parsed;
  const writer = context.writerFor(specName);
  if (typeof writer === "string") return `phase set: ${writer}`;
  return renderWritten("set", writer.set({ phase, fields }));
}
