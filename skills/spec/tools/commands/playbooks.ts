import { exactPhase } from "../context/select-phase";
import { readLocalPlans, type PlanReadDeps } from "../plan/read-plans";
import { findSpecs } from "../core/spec-folders";
import { playbooksForSpec } from "../playbook/playbooks";
import { renderPlaybooks } from "../playbook/render";

export function playbooksReport(projectDir: string, specName: string | undefined, deps?: PlanReadDeps): string {
  if (!specName) return "usage: playbooks <spec-name>";
  const [spec] = findSpecs(projectDir, specName);
  if (!spec) return `playbooks: no spec named ${specName}`;
  const phase = deps?.workflow?.phase ? exactPhase(readLocalPlans(projectDir, deps, new Date()).state(spec).phases, deps.workflow.phase) : undefined;
  const playbooks = playbooksForSpec(projectDir, spec, phase?.playbook);
  return playbooks.length > 0 ? renderPlaybooks(playbooks) : `No playbook applies to ${specName}.`;
}
