import type { BoardBinding } from "../sessions/board-writer";
import type { SourceRef } from "../runtime/sessions";
import { docsOf, type AnySpec, type CommittedDocs } from "../core/spec-docs";
import { findSpecs } from "../core/spec-folders";
import { OLDER_PLUGIN } from "../record/write";
import { hasBoardBanner } from "./banner";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { recordPortsOf, type Seamed } from "../core/git-seams";
import type { Runner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import type { SpecState } from "../core/spec-state";
import type { FieldsSource, MarksSource, ScheduleSource } from "../graph/nodes";
import { cardSchedules, type CardSchedule } from "../cards/spec-card";
import type { RecordFields } from "../graph/spec-fields";
import { CARDS_LAYOUT, FIELDS_LAYOUT, supportsSpecLayout } from "../record/layout";
import type { PrDoc } from "./docs/pr-doc";
import type { SpecDoc } from "./docs/spec-doc";
import { readSpecPrDocs } from "./pr-sync";
import { listOutbox, outboxDir, type OutboxEntry } from "../record/outbox";
import { hasLanded } from "../record/replay";
import { visibleDocuments } from "../record/visible-documents";
import { gitRecordReadPort, readRecord, recordViewOf, type RecordRead, type RecordReadOptions, type RecordReadPort } from "../record/read";
import { INTENT_PLANNERS } from "./intents";
import { aboutOf } from "../questions/question-doc";
import { questionsFolder, specDocPath, validateRecordDoc } from "./kinds";
import { completePlan, joinedPhaseMarks, readJoinedPlan, stateSourceFor, type JoinedPlan, type SpecSource } from "./state-source";

export interface PlanSource {
  // When local intents overlay the board, keep the original evidence for publication decisions.
  published?: PlanSource;
  state: SpecSource;
  marks: MarksSource;
  fields: FieldsSource;
  schedule: ScheduleSource;
  isJoined(spec: string): boolean;
  joined(spec: string): JoinedPlan | undefined;
  // A spec's PR documents once it is on layout 2; before that its PR lines are in pr-opening.md.
  prs(spec: string): PrDoc[] | undefined;
  record: RecordRead;
  // Changes this clone queued while origin was unreachable; reads already show them.
  pending: number;
}

// `project`: a checkout, or the documents of a commit.
export function planWriteProblem(project: string | CommittedDocs, plans: PlanSource, spec: string): string | undefined {
  const { record } = plans;
  if (record.kind === "newer") return OLDER_PLUGIN;
  if (record.kind === "none" && record.problem) return record.problem;
  const joined = plans.joined(spec);
  if (joined) {
    if (!supportsSpecLayout(joined.spec.layout)) return OLDER_PLUGIN;
    if (!completePlan(joined, spec)) {
      return `incomplete or mismatched board plan for ${spec}`;
    }
    return;
  }
  if (record.kind === "read" && record.view.version(specDocPath(spec)) !== undefined) return `unreadable board plan for ${spec}`;
  const files: AnySpec[] = typeof project === "string" ? findSpecs(project, spec) : project.named(spec);
  if (files.some((each) => hasBoardBanner(docsOf(each).read("progress.md") ?? ""))) return `the board plan for ${spec} is unavailable`;
}

export function sourceProblem(root: string | CommittedDocs, plans: PlanSource, name: string) {
  const problem = planWriteProblem(root, plans, name);
  if (problem) return problem;
  const joined = plans.joined(name);
  if (!joined) return;
  const paths = recordViewOf(plans.record)?.paths() ?? [];
  const questions = joined.questions ?? [];
  if (paths.filter(path => path.startsWith(questionsFolder(name))).length !== questions.length)
    return "Unreadable questions for " + name;
  for (const q of questions) {
    const target = aboutOf(q.about);
    const phase = joined.phases.find(p => p.id === target?.phase);
    if (!target || target.spec !== name || !phase || (target.task && !phase.tasks.some(t => t.id === target.task)))
      return "Conflicting question target " + q.about;
  }
}

export const FILES_ONLY: PlanSource = planSourceOf({ kind: "none" });

// What a plan read needs from its command: the runner, and the seams a test swaps for fakes.
export interface PlanReadDeps extends Seamed, BoardBinding {
  runner: Runner;
}

export function readPlans(git: Git, options: RecordReadOptions & { fetchTimeoutMs?: number; read?: RecordReadPort; sources?: readonly SourceRef[] }): PlanSource {
  const port = options.read ?? gitRecordReadPort(git, options.fetchTimeoutMs);
  const read: RecordRead = port ? readRecord(port, options) : { kind: "none" };
  if (!port || read.kind !== "read") return planSourceOf(read);
  const queued = queuedIntents(git, options.sources);
  if (!queued.length) return planSourceOf(read);
  const view = visibleDocuments(read.view, queued, INTENT_PLANNERS, { validate: validateRecordDoc, sources: options.sources, landed: (change) => hasLanded(port, read.view.tip, change) });
  const plans = planSourceOf({ ...read, view }, queued.length);
  return { ...plans, published: planSourceOf(read) };
}

function queuedIntents(git: Git, sources?: readonly SourceRef[]): OutboxEntry[] {
  const common = gitCommonDir(git);
  return common.ok ? listOutbox(outboxDir(common.value), sources).filter((entry) => entry.refused === undefined) : [];
}

export function planSourceOf(record: RecordRead, pending = 0): PlanSource {
  const view = recordViewOf(record);
  const decoded = new Map<string, JoinedPlan | undefined>();
  const plan = (spec: string) => {
    if (!view) return;
    if (!decoded.has(spec)) decoded.set(spec, readJoinedPlan(view, spec));
    return decoded.get(spec);
  };
  let schedules: Map<string, CardSchedule> | undefined;
  return {
    state: stateSourceFor(view, plan),
    marks: (spec) => {
      const joined = plan(spec);
      return joined ? joinedPhaseMarks(joined) : undefined;
    },
    fields: (spec) => {
      const joined = plan(spec)?.spec;
      return joined && joined.layout >= FIELDS_LAYOUT ? recordFieldsOf(joined) : undefined;
    },
    // A spec joined before layout 4 still reads CLAUDE.md until its upgrade makes its card.
    schedule: (spec) => {
      if (!view || (plan(spec)?.spec.layout ?? CARDS_LAYOUT) < CARDS_LAYOUT) return undefined;
      schedules ??= cardSchedules(view);
      return schedules.get(spec);
    },
    prs: (spec) => {
      const joined = plan(spec)?.spec;
      return view && joined && joined.layout >= FIELDS_LAYOUT ? readSpecPrDocs(view, spec) : undefined;
    },
    isJoined: (spec) => plan(spec) !== undefined,
    joined: plan,
    record,
    pending,
  };
}

// For a command that looks at every spec more than once and writes nothing: each folder is read once.
export function keepingStates(plans: PlanSource): PlanSource {
  const kept = new Map<string | AnySpec, SpecState<AnySpec>>();
  return { ...plans, state(spec, read) {
    if (read) return plans.state(spec, read);
    const key = spec.dir ?? spec;
    const state = kept.get(key) ?? plans.state(spec);
    kept.set(key, state);
    return { ...state, spec };
  } };
}

// Through the command's seams: a checkout they give no record port reads its files only.
export function readPlansWith(git: Git, deps: Seamed & BoardBinding, options: RecordReadOptions): PlanSource {
  const ports = recordPortsOf(git, deps);
  return ports ? readPlans(git, { ...options, read: ports.read, sources: deps.boardSession?.sources }) : FILES_ONLY;
}

// A command in a checkout whose settings turn the board on reads what every session here shares.
export function readPlansAt(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  return readPlansWith(gitAt(projectDir, deps.runner), deps, { from: loadSettings(projectDir).board.record ? "hub" : "clone", now });
}

// As origin has them right now, for what a release or a pull request is decided by.
export function readPlansNow(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  return readPlansWith(gitAt(projectDir, deps.runner), deps, { from: loadSettings(projectDir).board.record ? "origin" : "clone", now });
}

export type SpecPlans = Pick<PlanSource, "state" | "prs" | "joined">;

// Opens the record on the first spec asked for: a command aimed at a PR number never reads it.
export function plansOnDemandAt(projectDir: string, deps: PlanReadDeps, now: Date): SpecPlans {
  let plans: PlanSource | undefined;
  const open = () => (plans ??= readPlansAt(projectDir, deps, now));
  return { state: (spec) => open().state(spec), prs: (spec) => open().prs(spec), joined: (spec) => open().joined(spec) };
}

export function specStatesAt(projectDir: string, deps: PlanReadDeps, now: Date): SpecSource {
  return plansOnDemandAt(projectDir, deps, now).state;
}

// Hooks and the doctor never fetch: they read what the last fetch left.
export function readLocalPlans(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  return readPlansWith(gitAt(projectDir, deps.runner), deps, { from: "clone", now });
}

function recordFieldsOf({ status, owner, focus, ship, specBranch }: SpecDoc): RecordFields {
  return { ...(status ? { status } : {}), ...(owner ? { owner } : {}), ...(focus ? { focus } : {}), ...(ship ? { ship } : {}), ...(specBranch ? { specBranch } : {}) };
}
