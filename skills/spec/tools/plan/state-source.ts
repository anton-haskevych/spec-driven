import { prerequisiteRefs } from "../core/phase-edges";
import { parseFrontmatter } from "../core/frontmatter";
import { onDemand } from "../core/on-demand";
import { allTasksDone, countTasks, summarizePhaseEntry, type PhaseEntrySummary } from "../core/phase-entry";
import type { Spec } from "../core/spec-folders";
import { docsOf, type AnySpec, type ReadSpecFile } from "../core/spec-docs";
import { loadSpecStateFromFiles, staysOffCloud, type PhaseState, type SpecState } from "../core/spec-state";
import type { PhaseMark } from "../graph/nodes";
import { supportsSpecLayout } from "../record/layout";
import type { RecordView } from "../record/view";
import { phaseMerged, uncoveredTasks } from "./delivery-history";
import { readPhaseDoc, type PhaseDoc, type Task } from "./docs/phase-doc";
import { readSpecDoc, type SpecDoc } from "./docs/spec-doc";
import { deliverablesSection, isCheckboxLine, linesOutsideFences } from "./deliverables";
import { phaseDocPath, specDocPath } from "./kinds";
import { joinedNotes } from "./phase-notes";
import type { QuestionDoc } from "../questions/question-doc";
import { readSpecQuestions } from "../questions/read";

// `read` replaces the folder on disk, for documents of another branch.
export type SpecSource = <S extends AnySpec>(spec: S, read?: ReadSpecFile) => SpecState<S>;

export interface JoinedPlan {
  spec: SpecDoc;
  phases: PhaseDoc[];
  // Absent: none asked.
  questions?: QuestionDoc[];
}

const RUN_LIMIT = 5;

export function stateSourceFor(view: RecordView | undefined, lookup = (name: string) => view && readJoinedPlan(view, name)): SpecSource {
  return (spec, read) => {
    const plan = lookup(spec.name);
    if (!plan) return loadSpecStateFromFiles(spec, read);
    const docs = docsOf(spec);
    return { ...joinedSpecState(spec, read ?? docs.read, plan), reviewed: docs.has("reviews") };
  };
}

// A phase document that doesn't read is left out rather than guessed at from the frozen file.
export function readJoinedPlan(view: RecordView, name: string): JoinedPlan | undefined {
  const spec = readSpecDoc(view.doc(specDocPath(name))).doc;
  if (!spec) return undefined;
  const phases = spec.phases.flatMap((id) => {
    const doc = readPhaseDoc(view.doc(phaseDocPath(name, id))).doc;
    return doc ? [doc] : [];
  });
  const questions = readSpecQuestions(view, name);
  return questions.length > 0 ? { spec, phases, questions } : { spec, phases };
}

export function completePlan(plan: JoinedPlan, name: string): boolean {
  const { spec, phases } = plan;
  return spec.name === name && supportsSpecLayout(spec.layout) && spec.phases.length === phases.length
    && new Set(spec.phases).size === phases.length && phases.every((phase, i) => phase.id === spec.phases[i]);
}

export function readWritablePlan(view: RecordView, name: string): JoinedPlan | undefined {
  const plan = readJoinedPlan(view, name);
  return plan && completePlan(plan, name) ? plan : undefined;
}

export function joinedSpecState<S extends Spec>(spec: S, read: ReadSpecFile, plan: JoinedPlan): SpecState<S> {
  const phases = plan.phases.filter(doc => !doc.retired).map((doc) => joinedPhase(read, doc, plan.spec.name));
  return { spec, hasProgress: true, phases, inFlight: joinedNotes(read, phases, plan), ...(plan.spec.preferredOrder && { preferredOrder: plan.spec.preferredOrder }) };
}

export function joinedPhaseMarks(plan: JoinedPlan): PhaseMark[] {
  const complete = completePlan(plan, plan.spec.name);
  return plan.phases.map(doc => {
    const waits = prerequisiteRefs(doc);
    return {
      id: doc.id, done: !!doc.retired || phaseDocDone(doc), deployed: doc.deployed !== undefined,
      ...(!complete && { incomplete: true }), ...(!doc.retired && !phaseComplete(doc) && { unfinished: true }),
      ...(!doc.code && { code: false }), ...(doc.work && { work: doc.work }), ...(waits.length && { waits }),
      ...(phaseMerged(doc) && { merged: true }), ...(awaitsNextRelease(doc) && { unshipped: true }),
      ...(openAfterDeploy(doc) && { openAfterDeploy: true }), ...(doc.retired && { retired: true as const }),
    };
  });
}

// A release carried part of it and finished work is still to follow.
function awaitsNextRelease(doc: PhaseDoc): boolean {
  return !!doc.merges?.length && uncoveredTasks(doc).some(task => task.done);
}

function openAfterDeploy(doc: PhaseDoc): boolean {
  return doc.deployed !== undefined && doc.tasks.some(task => !task.done);
}

export function phaseComplete(doc: PhaseDoc): boolean {
  return (!doc.code || !!doc.deployed) && allTasksDone(countTasks(doc.tasks)) && !doc.tasks.some(task => task.unpushed);
}

export function phaseDocDone(doc: PhaseDoc): boolean {
  return doc.deployed !== undefined || (!doc.tasks.some(t => t.unpushed) && allTasksDone(countTasks(doc.tasks)));
}

function joinedPhase(read: ReadSpecFile, doc: PhaseDoc, spec: string): PhaseState {
  const count = countTasks(doc.tasks);
  const text = onDemand(() => {
    const prose = read(doc.file);
    const parsed = prose === undefined ? undefined : parseFrontmatter(prose);
    const lines = doc.tasks.map(taskLine);
    const composed = prose === undefined || !parsed ? undefined : composePhase(parsed.kind === "invalid" ? prose : parsed.body, lines);
    const liveTasks = { record: phaseDocPath(spec, doc.id), end: composed?.end, lines, prose: composed?.prose };
    return { entry: composed?.entry, liveTasks, ...staysOffCloud(parsed?.kind === "ok" ? parsed.data : undefined) };
  });
  const fromProse = onDemand((): Partial<PhaseEntrySummary> => {
    const { entry } = text();
    return entry === undefined ? {} : summarizePhaseEntry(entry);
  });
  return {
    id: doc.id,
    name: doc.title,
    done: phaseDocDone(doc),
    ...(allTasksDone(count) && doc.tasks.some(t => t.unpushed) && { pendingPush: true }),
    deployed: doc.deployed !== undefined,
    ...(phaseMerged(doc) && { merged: true }), ...(awaitsNextRelease(doc) && { unshipped: true }),
    ...(openAfterDeploy(doc) && { openAfterDeploy: true }),
    ...(doc.deployed ? { deployedOn: doc.deployed } : {}),
    pointer: doc.file,
    edges: { declared: true, needs: doc.needs, needsMerged: doc.needsMerged ?? [], needsDeployed: doc.needsDeployed ?? [], sameFilesAs: doc.sameFilesAs ?? [], ...(doc.pr ? { pr: doc.pr } : {}) },
    get entry() { return text().entry; },
    get liveTasks() { return text().liveTasks; },
    summary: {
      get goal() { return fromProse().goal; }, get outcome() { return fromProse().outcome; }, get work() { return fromProse().work; },
      deliverables: count, nextRun: firstOpenRun(doc.tasks),
    },
    schedule: { ...(doc.due ? { due: doc.due } : {}), problems: [] },
    ...(doc.why && { why: doc.why }),
    ...(doc.work && { work: doc.work }),
    code: doc.code,
    playbook: doc.playbook,
    ...(doc.gate ? { gate: doc.gate } : {}),
    get cloud() { return text().cloud; },
  };
}

export function composePhase(body: string, tasks: readonly string[]) {
  const lines = body.split("\n");
  const section = deliverablesSection(lines);
  const live = ["## Deliverables", "", ...tasks];
  if (section) {
    const rest = lines.slice(section.end);
    const throughTasks = [...lines.slice(0, section.start), ...live].join("\n");
    return { prose: [...lines.slice(0, section.start), ...rest].join('\n'), entry: [throughTasks, "", ...rest].join("\n"), end: throughTasks.length };
  }
  const outside = new Set(linesOutsideFences(lines));
  const kept = lines.filter((line, index) => !outside.has(index) || !isCheckboxLine(line)).join("\n").replace(/\n+$/, "");
  const throughTasks = `${kept}\n\n${live.join("\n")}`;
  return { prose: kept, entry: throughTasks + "\n", end: throughTasks.length };
}

export function taskLine(task: Task): string {
  return `- [${task.done ? "x" : " "}] ${task.id} ${task.text}${task.evidence ? ` — ${task.evidence}` : ""}`;
}

function firstOpenRun(tasks: readonly Task[]): string[] {
  const start = tasks.findIndex((task) => !task.done);
  if (start === -1) return [];
  const end = tasks.findIndex((task, index) => index > start && task.done);
  return tasks.slice(start, end === -1 ? undefined : end).slice(0, RUN_LIMIT).map((task) => `${task.id} ${task.text}`);
}
