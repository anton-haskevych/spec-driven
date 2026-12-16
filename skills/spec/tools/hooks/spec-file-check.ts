import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import { isRecord } from "../core/frontmatter";
import { findProjectDir, locateSpecFile, type SpecFileLocation } from "../core/spec-folders";
import { allowedStatuses } from "../core/taxonomy";
import { error, formatIssues, type Issue } from "../doctor/issue";
import { checkBacklogItem } from "../doctor/backlog-item";
import { checkLedgerEntry } from "../doctor/ledger";
import { checkProjectLesson } from "../doctor/project-lesson";
import { checkSpecMeta } from "../doctor/spec-meta";
import { linkIssues } from "../graph/checks";
import { loadNodes } from "../graph/nodes";
import { systemRunner, type Runner } from "../core/run";
import { readLocalPlans, type PlanSource } from "../plan/read-plans";
import { hasBoardBanner } from "../plan/banner";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { specFieldsFromFiles } from "../plan/upgrade";
import { FIELDS_LAYOUT } from "../record/layout";
import { changedPlanParts, changedSpecFields, joinedEditProblem, movedFieldsProblem } from "./frozen-plan-edits";
import { phaseEdgeIssues } from "../doctor/phase-edges";
import { phaseGateIssues } from "../doctor/phase-gates";
import { phaseScheduleIssues } from "../doctor/schedule";
import { taskPhaseIssues } from "../doctor/task-phases";
import { checkPlaybook, phasePlaybookIssues } from "../doctor/playbooks";
import { checkSettings } from "../doctor/settings";
import { loadGates } from "../playbook/gates";
import { loadPlaybooks } from "../playbook/playbooks";
import { projectFieldValues } from "../core/taxonomy";
import { isoDay } from "../core/schedule";

const WATCHED_TOOLS = new Set(["Write", "Edit", "MultiEdit"]);

const PROJECT_LESSON = /\/docs\/specs\/_ledger\/(?!INDEX\.md$)[^/]+\.md$/;
const BACKLOG_ITEM = /\/docs\/specs\/_backlog\/(_closed\/)?[^/]+\.md$/;
const SETTINGS = /\/docs\/specs\/_playbook\/settings\.md$/;
const PLAYBOOK = /\/docs\/specs\/_playbook\/[^/]+\.md$/;
const PROJECT_FILES = [PROJECT_LESSON, BACKLOG_ITEM, PLAYBOOK];

export function issuesForWrittenFile(filePath: string, projectDir: string, runner: Runner = systemRunner, readOnlyBoard = false): Issue[] {
  const location = locateSpecFile(filePath);
  const projectFile = PROJECT_FILES.some((pattern) => pattern.test(filePath));
  const text = location || projectFile ? readTextIfExists(filePath) : undefined;
  if (text === undefined) return [];
  if (projectFile) return projectFileIssues(filePath, text, projectDir);
  return location ? specFileIssues(location, filePath, text, { projectDir, runner, readOnlyBoard }) : [];
}

function projectFileIssues(filePath: string, text: string, projectDir: string): Issue[] {
  if (PROJECT_LESSON.test(filePath)) return checkProjectLesson(filePath, text);
  if (SETTINGS.test(filePath)) return checkSettings(filePath, text, loadGates(projectDir));
  if (PLAYBOOK.test(filePath)) return checkPlaybook(filePath, text, (field) => projectFieldValues(projectDir, field));
  const backlog = BACKLOG_ITEM.exec(filePath);
  return backlog ? checkBacklogItem(filePath, text, backlog[1] !== undefined) : [];
}

interface FileCheck {
  projectDir: string;
  runner: Runner;
  readOnlyBoard: boolean;
}

function specFileIssues(location: SpecFileLocation, filePath: string, text: string, check: FileCheck): Issue[] {
  const { projectDir, runner } = check;
  if (location.pathInSpec === "CLAUDE.md") {
    const links = linkIssues(loadNodes(projectDir), location.spec.name, filePath);
    const plan = readLocalPlans(projectDir, { runner }, new Date()).joined(location.spec.name)?.spec;
    const moved = plan && plan.layout >= FIELDS_LAYOUT ? movedFieldIssues(plan, filePath, text, check) : [];
    return [...checkSpecMeta(filePath, text, allowedStatuses(projectDir)), ...links, ...moved];
  }
  if (location.pathInSpec.startsWith("phases/") || location.pathInSpec === "progress.md") {
    const plans = readLocalPlans(projectDir, { runner }, new Date());
    const frozen = plans.isJoined(location.spec.name) ? frozenPlanIssues(location, filePath, text, check) : [];
    return location.pathInSpec === "progress.md" ? frozen : [...frozen, ...phaseFileIssues(location, projectDir, plans)];
  }
  if (isLedgerEntry(location.pathInSpec)) {
    const ledgerDir = dirname(filePath);
    return checkLedgerEntry(filePath, text, (name) => existsSync(join(ledgerDir, name)));
  }
  return [];
}

// A PostHook can't stop the edit; blocking feedback makes Claude undo it. Compared with the committed copy,
// so the frozen file drifting behind the record is never flagged, only this edit.
function frozenPlanIssues(location: SpecFileLocation, filePath: string, text: string, { runner, readOnlyBoard }: FileCheck): Issue[] {
  const committed = runner.run(["git", "show", `HEAD:./${basename(filePath)}`], { cwd: dirname(filePath) });
  if (committed.code !== 0) return [];
  const parts = changedPlanParts(location.pathInSpec, committed.stdout, text);
  return parts.length === 0 ? [] : [error(filePath, joinedEditProblem(location.spec.name, parts, readOnlyBoard))];
}

function movedFieldIssues(plan: SpecDoc, filePath: string, text: string, { runner, readOnlyBoard }: FileCheck): Issue[] {
  const dir = dirname(filePath);
  const committed = runner.run(["git", "show", `HEAD:./${basename(filePath)}`], { cwd: dir });
  if (committed.code !== 0) return [];
  const fields = changedSpecFields(committed.stdout, text).filter(field =>
    field !== "status" || !initialGuideStatus(plan, dir, text, runner));
  return fields.length === 0 ? [] : [error(filePath, movedFieldsProblem(basename(dir), fields, readOnlyBoard))];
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

function phaseFileIssues(location: SpecFileLocation, projectDir: string, plans: PlanSource): Issue[] {
  const state = plans.state(location.spec);
  const pointer = location.pathInSpec;
  const playbooks = new Set(loadPlaybooks(projectDir).map((playbook) => playbook.name));
  return [
    ...phaseEdgeIssues(state, loadNodes(projectDir, plans), pointer),
    ...phaseScheduleIssues(state, isoDay(new Date()), pointer),
    ...taskPhaseIssues(state, pointer),
    ...phaseGateIssues(state, pointer),
    ...phasePlaybookIssues(state, playbooks, pointer),
  ];
}

function isLedgerEntry(pathInSpec: string): boolean {
  const parts = pathInSpec.split("/");
  return parts.length === 2 && parts[0] === "ledger" && pathInSpec.endsWith(".md") && basename(pathInSpec) !== "INDEX.md";
}

export function hookResponse(payload: unknown, fallbackDir: string, runner: Runner = systemRunner): string | undefined {
  if (!isRecord(payload) || !WATCHED_TOOLS.has(String(payload.tool_name))) return undefined;
  const input = payload.tool_input;
  const rawPath = isRecord(input) ? input.file_path : undefined;
  if (typeof rawPath !== "string") return undefined;

  const projectDir = findProjectDir(typeof payload.cwd === "string" ? payload.cwd : fallbackDir);
  const filePath = isAbsolute(rawPath) ? rawPath : join(projectDir, rawPath);
  const errors = issuesForWrittenFile(filePath, projectDir, runner).filter((issue) => issue.severity === "error");
  if (errors.length === 0) return undefined;

  const reason = `spec doctor found problems in the file you just wrote:\n${formatIssues(errors, projectDir)}\nFix them before moving on.`;
  return JSON.stringify({ decision: "block", reason });
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const response = raw.trim() ? hookResponse(JSON.parse(raw), process.cwd()) : undefined;
    if (response) console.log(response);
  } catch {
    // Fail open: a broken check must never interrupt the session.
  }
  process.exit(0);
}
