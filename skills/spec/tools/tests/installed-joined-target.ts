import { fullCommit } from "../core/commit";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { loadSettings } from "../playbook/settings";
import { NOTES_LAYOUT, RECORD_LAYOUT, RECORD_REF } from "../record/layout";

export function joinedTarget({ cwd, origin }: { cwd: string; origin: string }, { spec, phase }: { spec: string; phase: string }) {
  const settings = loadSettings(cwd);
  if (settings.docs !== "main" || !settings.board.record) return false;
  const bare = gitAt(origin, systemRunner);
  const head = bare.out(["symbolic-ref", "HEAD"]);
  const tip = bare.out(["--no-replace-objects", "rev-parse", "--verify", RECORD_REF]);
  if (!head.ok || head.value !== "refs/heads/main" || !tip.ok || !fullCommit(tip.value)) return false;
  const load = (path: string) => {
    const result = bare.out(["--no-replace-objects", "cat-file", "blob", tip.value + ":" + path]);
    return result.ok ? parseJson(result.value) : undefined;
  };
  const plan = readSpecDoc(load(specDocPath(spec))).doc;
  const row = readPhaseDoc(load(phaseDocPath(spec, phase))).doc;
  if (plan?.name !== spec || plan.layout < NOTES_LAYOUT || plan.layout > RECORD_LAYOUT
    || !plan.phases.includes(phase) || row?.id !== phase || !row.handoff) return false;
  return { tip: tip.value, spec, phase, planVersion: plan.planVersion, tasks: row.tasks, handoff: row.handoff };
}

