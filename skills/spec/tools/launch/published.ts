import { lstatSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { exactPhase } from "../context/select-phase";
import { parseFrontmatter } from "../core/frontmatter";
import { openPark } from "../core/park";
import type { Result } from "../core/result";
import { resolveSpec } from "../core/spec-folders";
import type { PhaseState, SpecState } from "../core/spec-state";
import { planWriteProblem, type PlanSource } from "../plan/read-plans";
import { specLayout, type SpecLayout } from "../pr/groups";

export function launchLayout(
  projectDir: string, plans: PlanSource, spec: string, id: string | { group: string },
): Result<{ state: SpecState; layout: SpecLayout }> {
  const result = observedLayout(projectDir, plans, spec, id);
  if (result.ok && result.value.state.inFlight?.some(note => openPark(note.text)))
    return { ok: false, reason: "parked launch work" };
  return result;
}

// A parked question blocks dispatch. Its existing worker still needs observation.
export function observedLayout(
  projectDir: string, plans: PlanSource, spec: string, id: string | { group: string },
): Result<{ state: SpecState; layout: SpecLayout }> {
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  if (!["CLAUDE.md", "progress.md"].every((name) => localFile(join(folder.dir, name))))
    return { ok: false, reason: "launch needs the spec and progress in this checkout" };
  const problem = planWriteProblem(projectDir, plans, spec);
  if (problem) return { ok: false, reason: problem };
  const state = plans.state(folder);
  const joined = plans.joined(spec);
  const phases = typeof id === "string" ? [exactPhase(state.phases, id)] : state.phases.filter(p => p.edges.pr === id.group);
  if (!phases.length) return { ok: false, reason: "missing launch group" };
  for (const phase of phases) {
    if (!state.hasProgress || !phase?.entry?.trim() || (typeof id === "string" && phase.done) || !phase.code)
      return { ok: false, reason: "missing or ambiguous open launch phase" };
    const file = join(folder.dir, phase.pointer);
    if (!file.startsWith(join(folder.dir, "phases") + sep) || !localFile(file))
      return { ok: false, reason: "cannot verify launch phase file" };
    if (!joined && !validMetadata(phase))
      return { ok: false, reason: "cannot verify launch phase metadata" };
  }
  return { ok: true, value: { state, layout: specLayout(state, joined?.spec.specBranch) } };
}

function localFile(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true && realpathSync(path) === path;
}

function validMetadata(phase: PhaseState): boolean {
  const parsed = parseFrontmatter(phase.entry ?? "");
  if (parsed.kind !== "ok") return parsed.kind === "none";
  if ("pr" in parsed.data && phase.edges.pr === undefined) return false;
  return !("code" in parsed.data) || typeof parsed.data.code === "boolean";
}
