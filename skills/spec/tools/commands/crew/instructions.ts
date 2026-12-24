import { resolveSpec } from "../../core/spec-folders";
import type { Result } from "../../core/result";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import type { CrewDeps } from "../../crew/deps";
import { instructionLines } from "../../crew/overseer/briefing";
import { instructionsOf } from "../../crew/overseer/instruction-store";
import type { ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { SPEC_NAME } from "../../launch/title";
import { readPlansAt } from "../../plan/read-plans";
import { pickGroup, specLayout } from "../../pr/groups";

// `crew instructions`: what counts now, for a worker about its phase and for a person who asks what the crew is held to.

export const INSTRUCTIONS_USAGE = "crew instructions [<spec> [<phase or group>]]";

export function showInstructions(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): string {
  const [spec, part, ...more] = args;
  if (more.length || args.some((word) => word.startsWith("-")) || (spec !== undefined && !SPEC_NAME.test(spec))) return `usage: ${INSTRUCTIONS_USAGE}`;
  const open = crews.store.read().runs.filter(({ commonDir, state }) => commonDir === crews.commonDir && state !== "finished");
  if (spec === undefined) return open.flatMap((run) => [`Crew on ${run.spec ?? "the whole board"}:`, ...orNone(instructionLines(rowsOf(crews, run), "overseer"))]).join("\n") || "crew instructions: no crew is open here";
  // The crew of the whole board works on it when it has none of its own.
  const run = open.find((each) => each.spec === spec) ?? open.find((each) => each.spec === undefined);
  if (!run) return `crew instructions: no crew works on ${spec}`;
  const rows = rowsOf(crews, run);
  if (part === undefined) return orNone(instructionLines(rows.filter((row) => row.spec === undefined || row.spec === spec), "overseer")).join("\n");
  const phases = phasesOf(root, spec, part, deps);
  return phases.ok ? orNone(instructionLines(rows, { spec, phases: phases.value })).join("\n") : `crew instructions: ${phases.reason}`;
}

const orNone = (lines: string[]) => lines.length ? lines : ["No instructions."];

function rowsOf({ hub }: ProjectCrews, { id }: CrewRun) {
  const rows = instructionsOf(hub, id);
  if (!rows.ok) throw Error(rows.reason);
  return rows.value;
}

function phasesOf(root: string, spec: string, part: string, deps: CrewDeps): Result<string[]> {
  if (isPhaseId(part)) return { ok: true, value: [normalizePhaseHint(part)] };
  const folder = resolveSpec(root, spec);
  if (typeof folder !== "string") {
    const plans = readPlansAt(root, deps, deps.now()), state = plans.state(folder);
    const group = pickGroup(state, part, specLayout(state, plans.joined(spec)?.spec.specBranch));
    return group.ok ? { ok: true, value: group.value.phases.map(({ id }) => id) } : group;
  }
  return { ok: false, reason: folder };
}
