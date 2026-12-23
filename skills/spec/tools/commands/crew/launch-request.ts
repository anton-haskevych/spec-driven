import { parseArgs } from "node:util";
import type { PhaseEdges } from "../../core/phase-edges";
import type { Result } from "../../core/result";

// Which worker the overseer asks for.

export const CREW_LAUNCH_USAGE = "crew launch execute <spec> <phase> | crew launch babysit <spec> <group> [hold] [--review <id>] [--note <text>]…";

export interface CrewLaunchRequest {
  subCommand: "execute" | "babysit";
  spec: string;
  target: string;
  hold: boolean;
  notes: readonly string[];
  // The changes request the PR's worker is started for, so it is not started for it twice.
  review?: number;
  picked?: { edges?: PhaseEdges; original?: string; handoff?: string; mergeBack?: true };
}

export function parseLaunch(args: readonly string[]): Result<CrewLaunchRequest> & { controller?: string } {
  const usage = { ok: false as const, reason: `usage: ${CREW_LAUNCH_USAGE}` };
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: { controller: { type: "string" }, note: { type: "string", multiple: true }, review: { type: "string" } }, allowPositionals: true, strict: true });
  } catch {
    return usage;
  }
  const [subCommand, spec, target, ...extra] = parsed.positionals;
  if ((subCommand !== "execute" && subCommand !== "babysit") || !spec || !target) return usage;
  const hold = subCommand === "babysit" && extra.length === 1 && extra[0] === "hold";
  if (extra.length > 0 && !hold) return usage;
  const { review } = parsed.values;
  if (review !== undefined && (subCommand !== "babysit" || !/^[1-9]\d*$/.test(review))) return usage;
  return { ok: true, controller: parsed.values.controller, value: { subCommand, spec, target, hold, notes: parsed.values.note ?? [], ...(review && { review: Number(review) }) } };
}
