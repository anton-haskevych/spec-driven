import { OLDER_PLUGIN } from "../../record/layout";
import { systemRunner, type Runner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { phaseWriterFor, type PhaseDeps, type PhaseWriter } from "../../plan/phase-writer";
import { readPlansAt, type PlanSource } from "../../plan/read-plans";

// What every action gets: the writer for its spec, picked once from one read of the record. A record on a
// newer layout reads as nothing; writing the files then would put the change where nobody reads it.
export interface PhaseContext {
  projectDir: string;
  deps: PhaseDeps;
  writerFor(specName: string): PhaseWriter | string;
  isJoined(specName: string): boolean;
}

export function systemPhaseDeps(runner: Runner = systemRunner): PhaseDeps {
  return { runner, env: process.env, now: () => new Date() };
}

export function phaseContext(projectDir: string, deps: PhaseDeps): PhaseContext {
  let plans: PlanSource | undefined;
  const read = () => (plans ??= readPlansAt(projectDir, deps, deps.now()));
  return {
    projectDir,
    deps,
    writerFor(specName) {
      if (read().record.kind === "newer") return OLDER_PLUGIN;
      const spec = resolveSpec(projectDir, specName);
      return typeof spec === "string" ? spec : phaseWriterFor(projectDir, spec, read(), deps);
    },
    isJoined: (specName) => read().isJoined(specName),
  };
}
