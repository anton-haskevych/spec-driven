import { docsOf, type AnySpec, type CommittedDocs } from "../core/spec-docs";
import { findSpecs } from "../core/spec-folders";
import { hasBoardBanner } from "./banner";
import { gitAt, type Git } from "../core/git";
import type { Seamed } from "../core/git-seams";
import type { Runner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import type { SpecState } from "../core/spec-state";
import type { FieldsSource, MarksSource, ScheduleSource } from "../graph/nodes";
import { cardSchedules, type CardSchedule } from "../cards/spec-card";
import type { RecordFields } from "../graph/spec-fields";
import { CARDS_LAYOUT, FIELDS_LAYOUT, OLDER_PLUGIN, supportsSpecLayout } from "../record/layout";
import type { PrDoc } from "./docs/pr-doc";
import type { SpecDoc } from "./docs/spec-doc";
import { readSpecPrDocs } from "./pr-sync";
import { gitRecordReadPort, readRecord, recordViewOf, type RecordRead, type RecordReadOptions, type RecordReadPort } from "../record/read";
import { withUnsent } from "../record/with-unsent";
import { planning } from "./intents";
import { aboutOf } from "../questions/question-doc";
import { questionsFolder, specDocPath } from "./kinds";
import { mergeTimes } from "../pr/seen-pulls";
import { fromHub } from "../workspaces/clone-hub";
import { specPrs, type SpecPrs } from "./spec-prs";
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
  // The same with the time of each merge, for whoever tells new work from shipped work. `observed`: documents to go by instead of
  // the board's.
  specPrs(spec: string, observed?: readonly PrDoc[]): SpecPrs | undefined;
  record: RecordRead;
  // Changes of this computer that the remote doesn't have yet. Reads show them.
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
export interface PlanReadDeps extends Seamed {
  runner: Runner;
}

export function readPlans(port: RecordReadPort | undefined, options: RecordReadOptions, mergedAt: MergeTimes): PlanSource {
  if (!port) return FILES_ONLY;
  const read = readRecord(port, options);
  if (read.kind !== "read" || !read.unsent?.length) return planSourceOf(read, 0, mergedAt);
  const applied: (typeof read.unsent)[number][] = [];
  const view = withUnsent(read.view, read.unsent, planning.planners, planning.validate, (change) => applied.push(change));
  return { ...planSourceOf({ ...read, view, unsent: applied }, read.unsent.length, mergedAt), published: planSourceOf(read, 0, mergedAt) };
}

type MergeTimes = () => SpecPrs["mergedAt"];

// What this computer's hub knows of GitHub. Read once, when somebody needs it.
export function mergeTimesAt(git: Git): MergeTimes {
  let known: SpecPrs["mergedAt"] | undefined;
  return () => known ??= fromHub(git, mergeTimes) ?? new Map();
}

// `mergedAt`: left out where nobody asks what shipped.
export function planSourceOf(record: RecordRead, pending = 0, mergedAt: MergeTimes = () => new Map()): PlanSource {
  const view = recordViewOf(record);
  const decoded = new Map<string, JoinedPlan | undefined>();
  const plan = (spec: string) => {
    if (!view) return;
    if (!decoded.has(spec)) decoded.set(spec, readJoinedPlan(view, spec));
    return decoded.get(spec);
  };
  let schedules: Map<string, CardSchedule> | undefined;
  const prs = (spec: string) => {
    const joined = plan(spec)?.spec;
    return view && joined && joined.layout >= FIELDS_LAYOUT ? readSpecPrDocs(view, spec) : undefined;
  };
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
    prs,
    specPrs(spec, observed = prs(spec)) {
      return observed && specPrs(observed, mergedAt());
    },
    isJoined: (spec) => plan(spec) !== undefined,
    joined: plan,
    record,
    pending,
  };
}

// For a command that looks at every spec more than once and writes nothing: each folder is read once.
export function keepingStates(plans: PlanSource, observed?: Iterable<SpecState<AnySpec>>): PlanSource {
  const kept = new Map<string | AnySpec, SpecState<AnySpec>>();
  for (const state of observed ?? []) kept.set(state.spec.dir ?? state.spec, state);
  return { ...plans, state(spec, read) {
    if (read) return plans.state(spec, read);
    const key = spec.dir ?? spec;
    const state = kept.get(key) ?? plans.state(spec);
    kept.set(key, state);
    return { ...state, spec };
  } };
}

export function originPlans(git: Git, deps: Seamed, now: Date): PlanSource {
  return readPlans(gitRecordReadPort(git, deps), { from: "origin", now }, mergeTimesAt(git));
}

// The board in the hub, whatever this folder's settings say: it can be older than the switch on main.
export function hubPlans(git: Git, deps: Seamed, now: Date): PlanSource {
  return readPlans(gitRecordReadPort(git, deps), { from: "hub", now }, mergeTimesAt(git));
}

function projectPlans(projectDir: string, deps: PlanReadDeps, now: Date, from: "origin" | "hub") {
  const git = gitAt(projectDir, deps.runner), port = gitRecordReadPort(git, deps);
  if (!port) return FILES_ONLY;
  return readPlans(port, { from: loadSettings(projectDir, deps.runner).board.record ? from : "clone", now }, mergeTimesAt(git));
}

export function readPlansAt(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  return projectPlans(projectDir, deps, now, "hub");
}

export function readPlansNow(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  return projectPlans(projectDir, deps, now, "origin");
}

export function publishedPlansNow(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  const plans = readPlansNow(projectDir, deps, now);
  return plans.published ?? plans;
}

export type SpecPlans = Pick<PlanSource, "state" | "prs" | "specPrs" | "joined">;

// Opens the record on the first spec asked for: a command aimed at a PR number never reads it.
export function plansOnDemandAt(projectDir: string, deps: PlanReadDeps, now: Date): SpecPlans {
  let plans: PlanSource | undefined;
  const open = () => (plans ??= readPlansAt(projectDir, deps, now));
  return { state: (spec) => open().state(spec), prs: (spec) => open().prs(spec), specPrs: (spec, observed) => open().specPrs(spec, observed), joined: (spec) => open().joined(spec) };
}

export function specStatesAt(projectDir: string, deps: PlanReadDeps, now: Date): SpecSource {
  return plansOnDemandAt(projectDir, deps, now).state;
}

// Hooks and the doctor never fetch: they read what the last fetch left.
export function readLocalPlans(projectDir: string, deps: PlanReadDeps, now: Date): PlanSource {
  const git = gitAt(projectDir, deps.runner);
  return readPlans(gitRecordReadPort(git, deps), { from: "clone", now }, mergeTimesAt(git));
}

function recordFieldsOf({ status, owner, focus, ship, specBranch }: SpecDoc): RecordFields {
  return { ...(status ? { status } : {}), ...(owner ? { owner } : {}), ...(focus ? { focus } : {}), ...(ship ? { ship } : {}), ...(specBranch ? { specBranch } : {}) };
}
