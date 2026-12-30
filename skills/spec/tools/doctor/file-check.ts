import { projectWaits } from "../plan/wait-graph";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import type { SpecState } from "../core/spec-state";
import { locateSpecFile, type SpecFileLocation, type SpecFolder } from "../core/spec-folders";
import { allowedStatuses } from "../core/taxonomy";
import { error, type Issue } from "./issue";
import { checkBacklogItem } from "./backlog-item";
import { checkLedgerEntry } from "./ledger";
import { checkProjectLesson } from "./project-lesson";
import { checkSpecMeta } from "./spec-meta";
import { linkIssues } from "../graph/checks";
import type { SpecNodes } from "../graph/around";
import { loadSpecsAround } from "../mainline/load-specs";
import type { Runner } from "../core/run";
import { FILES_ONLY, readLocalPlans, type PlanSource } from "../plan/read-plans";
import { hasBoardBanner } from "../plan/banner";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { specFieldsFromFiles } from "../plan/upgrade";
import { FIELDS_LAYOUT } from "../record/layout";
import { changedPlanParts, changedSpecFields, joinedEditProblem, movedFieldsProblem } from "../plan/frozen-plan-edits";
import { phaseEdgeIssues } from "./phase-edges";
import { phaseGateIssues } from "./phase-gates";
import { phaseScheduleIssues } from "./schedule";
import { taskPhaseIssues } from "./task-phases";
import { requestedIssues } from "./requested";
import { checkPlaybook, phasePlaybookIssues } from "./playbooks";
import { checkSettings } from "./settings";
import { loadGates } from "../playbook/gates";
import { loadPlaybooks } from "../playbook/playbooks";
import { projectFieldValues } from "../core/taxonomy";
import { isoDay } from "../core/schedule";

const PROJECT_LESSON = /\/docs\/specs\/_ledger\/(?!INDEX\.md$)[^/]+\.md$/;
const BACKLOG_ITEM = /\/docs\/specs\/_backlog\/(_closed\/)?[^/]+\.md$/;
const SETTINGS = /\/docs\/specs\/_playbook\/settings\.md$/;
const PLAYBOOK = /\/docs\/specs\/_playbook\/[^/]+\.md$/;
const PROJECT_FILES = [PROJECT_LESSON, BACKLOG_ITEM, PLAYBOOK];

function fileCheckInputs(projectDir: string, runner: Runner) {
  const now = new Date();
  let plans: PlanSource | undefined;
  const guides = new Map<string, SpecNodes>(), phases = new Map<string, SpecNodes>();
  let playbooks: Set<string> | undefined;
  const states = new Map<string, SpecState<SpecFolder>>();
  const localPlans = () => plans ??= readLocalPlans(projectDir, { runner }, now);
  function around(kept: Map<string, SpecNodes>, spec: string, source: PlanSource): SpecNodes {
    const nodes = kept.get(spec) ?? loadSpecsAround(projectDir, [spec], source, runner).nodes;
    kept.set(spec, nodes);
    return nodes;
  }
  return {
    projectDir, runner, today: isoDay(now),
    plans: localPlans,
    guideNodes: (spec: string) => around(guides, spec, FILES_ONLY),
    phaseNodes: (spec: string) => around(phases, spec, localPlans()),
    playbooks: () => playbooks ??= new Set(loadPlaybooks(projectDir).map(book => book.name)),
    state({ spec }: SpecFileLocation) {
      const state = states.get(spec.dir) ?? localPlans().state(spec);
      states.set(spec.dir, state);
      return state;
    },
  };
}

type FileCheck = ReturnType<typeof fileCheckInputs>;

export function createFileChecker(projectDir: string, runner: Runner) {
  const check = fileCheckInputs(projectDir, runner);
  return (file: string, suppliedText?: string): Issue[] => {
    const location = locateSpecFile(file);
    const projectFile = PROJECT_FILES.some(pattern => pattern.test(file));
    if (!location && !projectFile) return [];
    const text = suppliedText ?? readTextIfExists(file);
    if (text === undefined) return [];
    if (projectFile) return projectFileIssues(file, text, projectDir);
    return location ? specFileIssues(location, file, text, check) : [];
  };
}

function projectFileIssues(filePath: string, text: string, projectDir: string): Issue[] {
  if (PROJECT_LESSON.test(filePath)) return checkProjectLesson(filePath, text);
  if (SETTINGS.test(filePath)) return checkSettings(filePath, text, loadGates(projectDir));
  if (PLAYBOOK.test(filePath)) return checkPlaybook(filePath, text, (field) => projectFieldValues(projectDir, field));
  const backlog = BACKLOG_ITEM.exec(filePath);
  return backlog ? checkBacklogItem(filePath, text, backlog[1] !== undefined) : [];
}

function specFileIssues(location: SpecFileLocation, filePath: string, text: string, check: FileCheck): Issue[] {
  const { projectDir } = check;
  if (location.pathInSpec === "CLAUDE.md") {
    const links = linkIssues(check.guideNodes(location.spec.name), location.spec.name, filePath);
    const plan = check.plans().joined(location.spec.name)?.spec;
    const moved = plan && plan.layout >= FIELDS_LAYOUT ? movedFieldIssues(plan, filePath, text, check) : [];
    return [...checkSpecMeta(filePath, text, allowedStatuses(projectDir)), ...links, ...moved, ...requestedIssues(projectDir, location.spec, text, check.plans())];
  }
  if (location.pathInSpec.startsWith("phases/") || location.pathInSpec === "progress.md") {
    const plans = check.plans();
    const frozen = plans.isJoined(location.spec.name) ? frozenPlanIssues(location, filePath, text, check) : [];
    return location.pathInSpec === "progress.md" ? frozen : [...frozen, ...phaseFileIssues(location, check)];
  }
  if (isLedgerEntry(location.pathInSpec)) {
    const ledgerDir = dirname(filePath);
    return checkLedgerEntry(filePath, text, (name) => existsSync(join(ledgerDir, name)));
  }
  return [];
}

// A PostHook can't stop the edit; blocking feedback makes Claude undo it. Compared with the committed copy,
// so the frozen file drifting behind the record is never flagged, only this edit.
function frozenPlanIssues(location: SpecFileLocation, filePath: string, text: string, { runner }: FileCheck): Issue[] {
  const committed = runner.run(["git", "show", `HEAD:./${basename(filePath)}`], { cwd: dirname(filePath) });
  if (committed.code !== 0) return [];
  const parts = changedPlanParts(location.pathInSpec, committed.stdout, text);
  return parts.length === 0 ? [] : [error(filePath, joinedEditProblem(location.spec.name, parts))];
}

function movedFieldIssues(plan: SpecDoc, filePath: string, text: string, { runner }: FileCheck): Issue[] {
  const dir = dirname(filePath);
  const committed = runner.run(["git", "show", `HEAD:./${basename(filePath)}`], { cwd: dir });
  if (committed.code !== 0) return [];
  const fields = changedSpecFields(committed.stdout, text).filter(field =>
    field !== "status" || !initialGuideStatus(plan, dir, text, runner));
  return fields.length === 0 ? [] : [error(filePath, movedFieldsProblem(basename(dir), fields))];
}

function initialGuideStatus(plan: SpecDoc, dir: string, text: string, runner: Runner): boolean {
  if (plan.name !== basename(dir) || plan.planVersion !== 1) return false;
  if (plan.status !== "draft" && plan.status !== "active") return false;
  if (specFieldsFromFiles(text).status !== plan.status) return false;
  if (!hasBoardBanner(readTextIfExists(join(dir, "progress.md")) ?? "")) return false;
  const git = gitAt(dir, runner);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok || head.value !== plan.joinedFrom) return false;
  const progress = git.out(["ls-tree", head.value, "--", "progress.md"]);
  return progress.ok && !progress.value;
}

function phaseFileIssues(location: SpecFileLocation, check: FileCheck): Issue[] {
  const state = check.state(location);
  const pointer = location.pathInSpec;
  return [
    ...phaseEdgeIssues(state, check.phaseNodes(location.spec.name), pointer),
    ...phaseScheduleIssues(state, check.today, pointer),
    ...taskPhaseIssues(state, pointer, projectWaits(check.phaseNodes(location.spec.name), check.plans().state)),
    ...phaseGateIssues(state, pointer),
    ...phasePlaybookIssues(state, check.playbooks(), pointer),
  ];
}

function isLedgerEntry(pathInSpec: string): boolean {
  const parts = pathInSpec.split("/");
  return parts.length === 2 && parts[0] === "ledger" && pathInSpec.endsWith(".md") && basename(pathInSpec) !== "INDEX.md";
}
