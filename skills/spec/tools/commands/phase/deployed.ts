import { isoDay } from "../../core/schedule";
import { deployedOnMain } from "../../phases/deployed-land";
import { renderWritten } from "../../plan/phase-writer";
import { parseFlags } from "../../phases/args";
import type { PhaseContext } from "./context";

export const DEPLOYED_USAGE = "phase deployed <spec> <phase> [--date YYYY-MM-DD] [--land]";

export function phaseDeployed(context: PhaseContext, args: readonly string[]): string | Promise<string> {
  const parsed = parseFlags(args, { date: { type: "string" }, land: { type: "boolean" }, gate: { type: "string" }, pr: { type: "string" }, merge: { type: "string" } });
  const [specName, phase] = parsed?.positionals ?? [];
  if (!parsed || !specName || !phase) return `usage: ${DEPLOYED_USAGE}`;
  const day = parsed.values.date ?? isoDay(context.deps.now());
  const { land, gate, pr, merge } = parsed.values;
  const evidence = gate && pr && merge ? { gate, pr, merge } : undefined;
  if ((gate !== undefined || pr !== undefined || merge !== undefined) && (!evidence || !context.isJoined(specName)))
    return "phase deployed: gate evidence needs a joined phase, --gate, --pr and --merge";
  if (land && context.isJoined(specName) && !evidence) return "phase deployed: a joined gate needs --gate, --pr and --merge";
  // A joined spec's marker is on the record, which every tree reads: nothing lands on main.
  if (parsed.values.land && !context.isJoined(specName)) return deployedOnMain(context.projectDir, { spec: specName, phase, day }, context.deps.runner);
  const writer = context.writerFor(specName);
  if (typeof writer === "string") return `phase deployed: ${writer}`;
  return renderWritten("deployed", writer.deployed({ phase, day, ...evidence }));
}
