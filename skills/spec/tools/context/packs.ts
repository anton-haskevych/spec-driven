import { notesForPhase } from "../core/in-flight";
import { lastPark, parkOf } from "../core/park";
import type { WorkflowEntry } from "./overview";
import { chooseJob, type ExecuteJob, type LaunchPurpose } from "./execute-job";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { ReadySet } from "../ready/ready-set";
import { renderReadySet } from "../ready/render";
import type { Playbook } from "../playbook/playbooks";
import { renderExecutePlaybooks, renderOrientationPlaybooks } from "../playbook/render";
import type { Lesson } from "../lessons/project-ledger";
import { codeMapBlock } from "./code-map";
import { ledgerBlock } from "./ledger-block";
import { renderStatusTable, type StatusEvidence } from "./status-table";
import { projectLessonsBlock } from "./project-lessons";
import { fileBlock, kilobytes } from "./text";
import type { HeldPhases } from "../claims/live";
import { exactPhase } from "./select-phase";
import { firstUnheldBuilder } from "./held-phases";
import { workerReferences, locationOf, type PackReferences } from "./references";
import { phaseBlock, phaseDelivered } from "./phase-block";
import { inFlightBlock, workerNotes, wholeNotes } from "./in-flight";
import type { SpecFolder } from "../core/spec-folders";

export interface PackInput extends WorkflowEntry {
  state: SpecState<SpecFolder>;
  evidence?: StatusEvidence;
  doctor: string;
  lessons: readonly Lesson[];
  relations: string;
  ready: ReadySet;
  held: HeldPhases;
  playbooks: readonly Playbook[];
  unresolvedMatches?: boolean;
  settings?: string;
  lifecycle?: { status: string; stopped: boolean };
  stale?: string;
  managedPhase?: string;
  // The phase can go on, with this job.
  onJob?(job: ExecuteJob): void;
  startup?: string;
  // Of an assigned worker, also when its setup stopped.
  sentFor?: LaunchPurpose;
  answerTo?(question: string): string | undefined;
  // Who worked on this before, whose claims could not be checked, and where newer documents come from.
  pickedUp?: readonly string[];
}

const SMALL_FILE_LIMIT = 3000;
const DELIVERY_CHECK = "Check for the closing spec-pack tag and host truncation warnings. If cut, recover the full result before trusting coverage.";
const EVIDENCE_NOTE = "Follow execute.md → Work without code. Skip recon, preflight and TDD. Record evidence for every tick.";

function phaseStatus(phase: PhaseState, ready: ReadySet) {
  if (phase.done) return "complete";
  return ready.ready.some((candidate) => candidate.id === phase.id) ? "ready" : "waiting";
}

function lifecycleLine({ lifecycle }: PackInput): string[] {
  if (!lifecycle) return [];
  return [lifecycle.stopped ? `Stop execution: spec is ${lifecycle.status}. Inspection only.` : `Effective spec status: ${lifecycle.status}`];
}

function nextChunk({ state, ready, held, lifecycle, managedPhase }: PackInput): string {
  if (managedPhase !== undefined) {
    const phase = managedPhase && exactPhase(state.phases, managedPhase);
    if (!phase) return "Requested phase unavailable. Stop and check the target.";
    const status = phaseStatus(phase, ready);
    const available = status === "ready" && !lifecycle?.stopped;
    const heading = available ? "Next chunk" : "Requested phase";
    const items = available ? phase.summary?.nextRun ?? [] : [];
    return [
      `### ${heading}: Phase ${phase.id} — ${phase.name} (${status})`,
      ...parkLine(state, phase.id), ...items.map((item) => `- ${item}`),
    ].join("\n");
  }
  if (lifecycle?.stopped) return "";
  const { phase: next, skipped } = firstUnheldBuilder(state.spec.name, ready.ready, held);
  const skippedLine = skipped.length > 0 ? `\nSkipped: ${skipped.join(", ")}` : "";
  return next
    ? `### Next chunk: Phase ${next.id} — ${next.name}\n${[...parkLine(state, next.id), ...(next.summary?.nextRun ?? []).map((item) => `- ${item}`)].join("\n")}${skippedLine}`
    : `### Next chunk\n${nextChunkAbsent(ready, skipped)}`;
}

export function resumePack(input: PackInput): string {
  const { state, doctor, relations, ready, playbooks, settings, stale } = input;
  const notes = inFlightBlock(state.spec.dir, state.inFlight ?? []);
  if (!notes.stopped && !input.lifecycle?.stopped && !stale) input.onWorkflow?.("resume");
  return [
    `Stage A orientation. ${DELIVERY_CHECK} Recover any omitted required handoffs in full before acting.`,
    ...staleLine(stale),
    ...optionalLine(settings),
    ...lifecycleLine(input),
    ...pickedUpBlock(input),
    `### Status table\n${renderStatusTable(state, input.evidence)}`,
    `### Ready set\n${renderReadySet(ready)}`,
    notes.text,
    ...optionalLine(nextChunk(input)),
    ...renderOrientationPlaybooks(playbooks),
    `### Related specs\n${relations}`,
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

function hasRequiredInputs(input: PackInput, phase: PhaseState, references: PackReferences) {
  return phaseDelivered(phase, input.startup !== undefined) && references.ledgerIndex.text && references.instructions.text
    && references.stable.every(ref => ref.text) && (!phase.playbook || input.playbooks.some(book => book.name === phase.playbook));
}

export function executePack(input: PackInput, phase: PhaseState, pickNote: string, references: PackReferences): string {
  const { state, doctor, relations } = input;
  const notes = state.inFlight ?? [];
  const own = notesForPhase(notes, phase.id, phase.edges.pr);
  const status = phaseStatus(phase, input.ready);
  const worker = input.startup !== undefined;
  const waiting = input.ready.waiting.find(w => w.phase.id === phase.id);
  const holder = input.held.get(state.spec.name + "#" + phase.id);
  const handoffs = worker ? { text: "Other handoffs are available in the saved result if scope expands.", stopped: false }
    : inFlightBlock(state.spec.dir, own, notes.filter(note => !own.includes(note)));
  const choice = chooseJob({ phase, ready: status === "ready", ...(worker && { sentFor: input.sentFor ?? {} }) });
  const conflict = choice && "conflict" in choice ? choice.conflict : undefined;
  const park = parkOf(notes, phase.id), answer = park && input.answerTo?.(park.question);
  if (choice && "job" in choice && !handoffs.stopped && !input.lifecycle?.stopped && !input.stale
    && (!park || answer !== undefined) && hasRequiredInputs(input, phase, references)) {
    input.onJob?.(choice.job);
  }
  return [
    `${DELIVERY_CHECK} Resolve required gaps before acting.`,
    ...optionalLine(conflict),
    ...lifecycleLine(input),
    `Picked: Phase ${phase.id} — ${phase.name} (${pickNote})`,
    ...optionalLine(status === "ready" ? undefined : worker && phase.done
      ? finishedLine(phase.id, input.sentFor) : `Stop execution: Phase ${phase.id} is ${status}. Inspection only.`),
    ...pickedUpBlock(input),
    ...(answer === undefined ? parkLine(state, phase.id, worker) : [`Saved answer to this phase's open question: "${answer}". Record it with phase unpark before anything else, then build on it.`]),
    ...staleLine(input.stale),
    ...optionalLine(input.settings),
    ...(phase.code ? [] : [EVIDENCE_NOTE]),
    ...(worker ? [
      [phase.edges.pr && "Group " + phase.edges.pr, status, ...waiting?.reasons ?? [], holder && "Held by " + holder].filter(Boolean).join(" · "),
      input.startup,
      ...(phase.summary?.goal ? ["Goal: " + phase.summary.goal] : []),
      phaseBlock(phase, true),
      "### Required handoffs\n" + (wholeNotes(workerNotes(state, phase).selected) || "(none)"),
    ] : ["### Ready set\n" + renderReadySet(input.ready), phaseBlock(phase)]),
    ledgerBlock(references.ledgerIndex, phase.id),
    codeMapBlock(references.codeMap, phase.entry, worker ? phase.id : undefined),
    projectLessonsBlock(input.lessons, phase.entry, ...lessonRecall(input)),
    `### CLAUDE.md\n${fileBlock(references.instructions.text, worker ? Infinity : SMALL_FILE_LIMIT, locationOf(references.instructions))}`,
    renderExecutePlaybooks(input.playbooks, phase.playbook, input.unresolvedMatches),
    worker ? workerReferences(references.stable) : stableReferencesBlock(references.stable),
    `### Related specs\n${relations}`,
    handoffs.text,
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

function finishedLine(id: string, { review }: LaunchPurpose = {}): string {
  const sent = review && ` This worker was ${review}.`;
  return `All tasks of phase ${id} are done.${sent ?? ""} Do only what your brief asks for, such as the merge back or a review. Without that, stop.`;
}

// No phase could be picked. The work somebody else holds is then what the reader wants to know about.
export function unpickedPack(input: PackInput, reason: string, elsewhere: readonly PhaseState[]): string {
  const { state } = input;
  const notes = elsewhere.flatMap((phase) => notesForPhase(state.inFlight ?? [], phase.id, phase.edges.pr));
  return [reason, ...pickedUpBlock(input), ...(notes.length > 0 ? [inFlightBlock(state.spec.dir, [...new Set(notes)]).text] : [])].join("\n\n");
}

function pickedUpBlock({ pickedUp }: PackInput): string[] {
  return pickedUp?.length ? [`### Picked up from\n${pickedUp.join("\n")}`] : [];
}

function nextChunkAbsent(ready: ReadySet, skipped: readonly string[]): string {
  if (ready.ready.length > skipped.length) return "No unclaimed design or code is ready. Name a phase from the ready set to work on it.";
  if (skipped.length > 0) return `Every ready phase is in flight in another session: ${skipped.join(", ")}.`;
  return ready.waiting.length > 0 ? "No phase is ready; see the ready set." : "All phases complete — see pr-opening.md for the PR gate.";
}

function parkLine(state: SpecState, phaseId: string, worker = false): string[] {
  const park = lastPark(state.inFlight ?? [], phaseId);
  if (!park) return [];
  if (worker) return [park.answer ? "Answered: see required handoffs below." : "Parked: stop and check the full question below."];
  if (park.question.length + (park.recommend?.length ?? 0) + (park.answer?.text.length ?? 0) > 500) {
    return [`${park.answer ? "Answered" : "Parked"}: Phase ${phaseId} — stop and read the full in-flight question and any answer.`];
  }
  if (park.answer) return [`Answered ${park.answer.at}: "${park.answer.text}" (Phase ${phaseId} asked "${park.question}"). Build on it.`];
  const advice = park.recommend ? ` · recommend ${park.recommend}` : "";
  return [`Parked: Phase ${phaseId} asks "${park.question}"${advice}. Unanswered: ask the user; a crew worker hands off.`];
}

function staleLine(stale: string | undefined): string[] {
  return stale ? [`Stale: ${stale} (propose \`/spec review\` to re-plan before building on it)`] : [];
}

function optionalLine(line: string | undefined): string[] {
  return line ? [line] : [];
}

function stableReferencesBlock(references: PackReferences["stable"]): string {
  const lines = references.map((ref) => ref.text === undefined
    ? `- Missing — ${locationOf(ref)}. Stop until available.`
    : `- Linked — ${ref.name} (${kilobytes(ref.text)})`);
  return ["### Read now (not inlined)", ...lines].join("\n");
}

function lessonRecall({ managedPhase, startup }: PackInput): [recall: string, more?: string] {
  if (managedPhase !== undefined) return ["read the applicable project lessons before editing matching files"];
  if (startup) return ["run `lessons recall <file…>` through the verified entry before edits, including when native feedback is unavailable"];
  return ["the edit hook shows its rule before you change a matching file", "the edit hook shows each before its file changes, or run `spec.ts lessons recall <file…>`"];
}
