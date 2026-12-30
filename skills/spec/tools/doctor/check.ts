import { findSpecs, listSpecs } from "../core/spec-folders";
import type { Runner } from "../core/run";
import type { SpecNodes } from "../graph/around";
import { loadEverySpec, loadSpecsAround } from "../mainline/load-specs";
import { loadSettings } from "../playbook/settings";
import { readLocalPlans, type PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import { backlogIssues } from "./backlog";
import { cardIssues } from "./cards";
import { gitattributesIssues } from "./gitattributes";
import type { Issue } from "./issue";
import { playbookIssues } from "./playbooks";
import { projectLedgerIssues } from "./project-ledger";
import { doctorContext, runDoctor } from "./run";
import { settingsFileIssues } from "./settings";

// What the doctor found, for its command and for whoever acts on it.
export interface Checkup {
  specs: number;
  // Of the specs themselves. The rest is nobody's in particular.
  inSpecs: Issue[];
  inRepo: Issue[];
  inProject: Issue[];
}

export interface CheckOptions {
  nodes?: SpecNodes;
  plans?: PlanSource;
  readOnlyBoard?: boolean;
}

// One spec, or all of them with what the project shares. Undefined: no spec has that name.
export function checkSpecs(projectDir: string, specName: string | undefined, runner: Runner, options: CheckOptions = {}): Checkup | undefined {
  const plans = options.plans ?? readLocalPlans(projectDir, { runner }, new Date());
  const specs = specName ? findSpecs(projectDir, specName) : listSpecs(projectDir);
  if (specName && specs.length === 0) return undefined;
  const nodes = options.nodes ?? (specName ? loadSpecsAround(projectDir, [specName], plans, runner) : loadEverySpec(projectDir, plans, runner)).nodes;
  const context = doctorContext(projectDir, plans, { ...options, nodes }), { gates } = context;
  const cards = cardIssues(projectDir, recordViewOf(plans.record), nodes, specName);
  const inSpecs = specs.flatMap((spec) => runDoctor(spec, context));
  return {
    specs: specs.length,
    inSpecs: specName ? [...inSpecs, ...cards] : inSpecs,
    inRepo: loadSettings(projectDir, runner).file ? [...settingsFileIssues(projectDir, gates), ...gitattributesIssues(projectDir, runner)] : [],
    inProject: specName ? [] : [...projectLedgerIssues(projectDir), ...backlogIssues(projectDir), ...playbookIssues(projectDir), ...cards],
  };
}
