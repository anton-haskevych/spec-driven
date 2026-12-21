import { findSpecs, listSpecs } from "../core/spec-folders";
import { isoDay } from "../core/schedule";
import { allowedStatuses } from "../core/taxonomy";
import { backlogIssues } from "../doctor/backlog";
import { cardIssues } from "../doctor/cards";
import { playbookIssues } from "../doctor/playbooks";
import { loadPlaybooks } from "../playbook/playbooks";
import { formatIssues, type Issue } from "../doctor/issue";
import { projectLedgerIssues } from "../doctor/project-ledger";
import { runDoctor } from "../doctor/run";
import { gitattributesIssues } from "../doctor/gitattributes";
import { settingsFileIssues } from "../doctor/settings";
import { systemRunner, type Runner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import { loadNodes } from "../graph/nodes";
import { loadGates } from "../playbook/gates";
import { parseDoctorFiles } from "../doctor/file-selectors";
import { doctorFileReport } from "./doctor-file";
import { readLocalPlans, type PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";

export const DOCTOR_USAGE = "doctor [<spec-name>] | doctor <spec-name> --file <path-relative-to-spec> [--file <path> …]";

export function doctorCommand(projectDir: string, args: readonly string[], runner: Runner = systemRunner, readOnlyBoard = false): string {
  if (args.length <= 1) return doctorReport(projectDir, args[0], runner, { readOnlyBoard });
  const files = parseDoctorFiles(args);
  if (files) return doctorFileReport(projectDir, files, runner, readOnlyBoard);
  return `usage: ${DOCTOR_USAGE}`;
}

export function doctorReport(projectDir: string, specName?: string, runner: Runner = systemRunner, options: { nodes?: ReturnType<typeof loadNodes>; plans?: PlanSource; readOnlyBoard?: boolean } = {}): string {
  const plans = options.plans ?? readLocalPlans(projectDir, { runner }, new Date());
  const specs = specName ? findSpecs(projectDir, specName) : listSpecs(projectDir);
  if (specName && specs.length === 0) {
    return `doctor: no spec named ${specName} under docs/specs/ or */docs/specs/`;
  }

  const statuses = allowedStatuses(projectDir);
  const nodes = options.nodes ?? loadNodes(projectDir, plans);
  const gates = loadGates(projectDir);
  const playbooks = new Set(loadPlaybooks(projectDir).map((playbook) => playbook.name));
  const context = { projectDir, statuses, nodes, gates, today: isoDay(new Date()), playbooks, plans, readOnlyBoard: options.readOnlyBoard };
  const specIssues = specs.flatMap((spec) => runDoctor(spec, context));
  const repo = repoIssues(projectDir, gates, runner);
  const projectIssues = specName ? [] : [...projectLedgerIssues(projectDir), ...backlogIssues(projectDir), ...playbookIssues(projectDir), ...cardIssues(projectDir, recordViewOf(plans.record), nodes)];
  const issues = specName ? [...specIssues, ...repo] : [...projectIssues, ...repo, ...specIssues];
  if (issues.length === 0) return `doctor: clean (${specs.length} spec${specs.length === 1 ? "" : "s"})`;

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const summary = `doctor: ${errors} errors, ${issues.length - errors} warnings`;
  return `${summary}\n${formatIssues(issues, projectDir)}`;
}

function repoIssues(projectDir: string, gates: ReadonlyMap<string, string[]> | undefined, runner: Runner): Issue[] {
  if (!loadSettings(projectDir).file) return [];
  return [...settingsFileIssues(projectDir, gates), ...gitattributesIssues(projectDir, runner)];
}
