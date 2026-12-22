import { outlineMarkdown } from "../core/markdown";
import { notesForPhase } from "../core/in-flight";
import { lastPark } from "../core/park";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { ReadySet } from "../ready/ready-set";
import { renderReadySet } from "../ready/render";
import type { Playbook } from "../playbook/playbooks";
import { renderExecutePlaybooks, renderOrientationPlaybooks } from "../playbook/render";
import type { Lesson } from "../lessons/project-ledger";
import { lessonsForFiles, pointToLesson } from "../lessons/recall";
import { codeMapBlock } from "./code-map";
import { ledgerBlock } from "./ledger-block";
import { renderStatusTable } from "./status-table";
import { fileBlock, kilobytes, splitAtBudget } from "./text";
import type { HeldPhases } from "../claims/live";
import { exactPhase } from "./select-phase";
import { firstUnheld } from "./held-phases";
import { workerReferences, locationOf, type PackReferences } from "./references";
import { pilotAllows, type LocalPilot } from "../runtime/workflow-capabilities";
import { phaseBlock } from "./phase-block";
import { inFlightBlock, workerNotes, wholeNotes } from "./in-flight";

export interface PackInput {
  unavailableClaims?: string;
  state: SpecState;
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
  workflow?: LocalPilot;
  managedPhase?: string;
  inlineReferences?: true;
  startup?: string;
}

const SMALL_FILE_LIMIT = 3000;
const PROJECT_LESSONS_LIMIT = 3000;
const DELIVERY_CHECK = "Check for the closing spec-pack tag and host truncation warnings. If cut, recover the full result before trusting coverage.";
const PATH_LIKE = /^[\w@.{}-]+(\/[\w@.{}*-]+)+$/;
const TASK_PHASE_NOTE = "Task phase (code: false): follow execute.md → Task phases. No recon, preflight or TDD; tick each item with its evidence.";

function phaseStatus(phase: PhaseState, ready: ReadySet) {
  if (phase.done) return "complete";
  return ready.ready.some((candidate) => candidate.id === phase.id) ? "ready" : "waiting";
}

function lifecycleLine({ lifecycle }: PackInput): string[] {
  if (!lifecycle) return [];
  return [lifecycle.stopped ? `Stop execution: spec is ${lifecycle.status}. Inspection only.` : `Effective spec status: ${lifecycle.status}`];
}

function nextChunk({ state, ready, held, workflow, lifecycle, managedPhase, unavailableClaims }: PackInput): string {
  if (unavailableClaims) return "Ownership unavailable. Check before selecting work. " + unavailableClaims;
  if (workflow || managedPhase !== undefined) {
    const id = workflow ? workflow.phase : managedPhase;
    const phase = id && exactPhase(state.phases, id);
    if (!phase) return "Requested phase unavailable. Stop and check the target.";
    const status = phaseStatus(phase, ready);
    const available = status === "ready" && !lifecycle?.stopped;
    const heading = (!workflow || workflow.mode === "resume") && available ? "Next chunk" : "Requested phase";
    const items = available ? phase.summary?.nextRun ?? [] : [];
    return [
      `### ${heading}: Phase ${phase.id} — ${phase.name} (${status})`,
      ...parkLine(state, phase.id, workflow), ...items.map((item) => `- ${item}`),
    ].join("\n");
  }
  if (lifecycle?.stopped) return "";
  const { phase: next, skipped } = firstUnheld(state.spec.name, ready.ready, held);
  const skippedLine = skipped.length > 0 ? `\nSkipped: ${skipped.join(", ")}` : "";
  return next
    ? `### Next chunk: Phase ${next.id} — ${next.name}\n${[...parkLine(state, next.id), ...(next.summary?.nextRun ?? []).map((item) => `- ${item}`)].join("\n")}${skippedLine}`
    : `### Next chunk\n${nextChunkAbsent(ready, skipped)}`;
}

export function resumePack(input: PackInput): string {
  const { state, doctor, relations, ready, playbooks, settings, stale, workflow } = input;
  return [
    `Stage A orientation. ${DELIVERY_CHECK} Recover any omitted required handoffs in full before acting.`,
    ...staleLine(stale, workflow),
    ...optionalLine(settings),
    ...lifecycleLine(input),
    `### Status table\n${renderStatusTable(state)}`,
    `### Ready set\n${renderReadySet(ready)}`,
    inFlightBlock(state.spec.dir, state.inFlight ?? []),
    ...optionalLine(nextChunk(input)),
    ...renderOrientationPlaybooks(playbooks),
    `### Related specs\n${relations}`,
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

export function executePack(input: PackInput, phase: PhaseState, pickNote: string, references: PackReferences): string {
  const { state, doctor, relations } = input;
  const notes = state.inFlight ?? [];
  const own = notesForPhase(notes, phase.id, phase.edges.pr);
  const status = phaseStatus(phase, input.ready);
  const worker = input.startup !== undefined;
  const waiting = input.ready.waiting.find(w => w.phase.id === phase.id);
  const holder = input.held.get(state.spec.name + "#" + phase.id);
  return [
    `${DELIVERY_CHECK} Resolve required gaps before acting.`,
    ...lifecycleLine(input),
    `Picked: Phase ${phase.id} — ${phase.name} (${pickNote})`,
    ...optionalLine(status === "ready" ? undefined : worker && phase.done
      ? `All tasks of phase ${phase.id} are done. Do only what your brief asks for, such as the merge back or a review. Without that, stop.` : `Stop execution: Phase ${phase.id} is ${status}. Inspection only.`),
    ...parkLine(state, phase.id, input.workflow, worker),
    ...staleLine(input.stale, input.workflow),
    ...optionalLine(input.settings),
    ...(phase.code ? [] : [TASK_PHASE_NOTE]),
    ...(worker ? [
      [phase.edges.pr && "Group " + phase.edges.pr, status, ...waiting?.reasons ?? [], holder && "Held by " + holder].filter(Boolean).join(" · "),
      input.startup,
      ...(phase.summary?.goal ? ["Goal: " + phase.summary.goal] : []),
      phaseBlock(phase, true),
      "### Required handoffs\n" + (wholeNotes(workerNotes(state, phase).selected) || "(none)"),
    ] : ["### Ready set\n" + renderReadySet(input.ready), phaseBlock(phase)]),
    ledgerBlock(references.ledgerIndex, phase.id),
    input.inlineReferences && references.codeMap.text !== undefined
      ? "### Code map\n" + references.codeMap.text : codeMapBlock(references.codeMap, phase.entry, worker ? phase.id : undefined),
    projectLessonsBlock(input, phase.entry),
    `### CLAUDE.md\n${fileBlock(references.instructions.text, input.inlineReferences || worker ? Infinity : SMALL_FILE_LIMIT, locationOf(references.instructions))}`,
    renderExecutePlaybooks(input.playbooks, phase.playbook, input.unresolvedMatches),
    worker ? workerReferences(references.stable) : stableReferencesBlock(references.stable, input.inlineReferences),
    `### Related specs\n${relations}`,
    worker ? "Other handoffs are available in the saved result if scope expands." : inFlightBlock(state.spec.dir, own, notes.filter((note) => !own.includes(note)), input.inlineReferences),
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

function nextChunkAbsent(ready: ReadySet, skipped: readonly string[]): string {
  if (skipped.length > 0) return `Every ready phase is in flight in another session: ${skipped.join(", ")}.`;
  return ready.waiting.length > 0 ? "No phase is ready; see the ready set." : "All phases complete — see pr-opening.md for the PR gate.";
}

function parkLine(state: SpecState, phaseId: string, workflow?: LocalPilot, worker = false): string[] {
  const park = lastPark(state.inFlight ?? [], phaseId);
  if (!park) return [];
  if (worker) return [park.answer ? "Answered: see required handoffs below." : "Parked: stop and check the full question below."];
  if (park.question.length + (park.recommend?.length ?? 0) + (park.answer?.text.length ?? 0) > 500) {
    return [`${park.answer ? "Answered" : "Parked"}: Phase ${phaseId} — stop and read the full in-flight question and any answer.`];
  }
  if (park.answer) return [`Answered ${park.answer.at}: "${park.answer.text}" (Phase ${phaseId} asked "${park.question}"). Build on it.`];
  const advice = park.recommend ? ` · recommend ${park.recommend}` : "";
  return [`Parked: Phase ${phaseId} asks "${park.question}"${advice}. Unanswered: ${workflow ? "stop and ask the user." : "ask the user; a crew worker hands off."}`];
}

function staleLine(stale: string | undefined, workflow?: LocalPilot): string[] {
  if (stale && workflow && !pilotAllows(workflow, "review")) return [`Stale: ${stale} (stop before building unless the user explicitly approves proceeding. Local review unavailable.)`];
  return stale ? [`Stale: ${stale} (propose \`/spec review\` to re-plan before building on it)`] : [];
}

function optionalLine(line: string | undefined): string[] {
  return line ? [line] : [];
}

function stableReferencesBlock(references: PackReferences["stable"], inline = false): string {
  if (inline) return references.map(ref => ref.text?.trim()
    ? "### " + ref.name + "\n" + ref.text
    : "Missing — " + locationOf(ref) + ". Stop until available.").join("\n\n");
  const lines = references.map((ref) => ref.text === undefined
    ? `- Missing — ${locationOf(ref)}. Stop until available.`
    : `- Linked — ${ref.name} (${kilobytes(ref.text)})`);
  return ["### Read now (not inlined)", ...lines].join("\n");
}

function projectLessonsBlock({ lessons, workflow, managedPhase, startup }: PackInput, phaseEntry: string | undefined): string {
  const paths = outlineMarkdown(phaseEntry ?? "").codeSpans.map((span) => span.code).filter((code) => PATH_LIKE.test(code));
  const matching = lessonsForFiles(lessons, paths);
  const { shown } = splitAtBudget(matching.map(pointToLesson), PROJECT_LESSONS_LIMIT, String);
  const recall = managedPhase !== undefined
    ? "read the applicable project lessons before editing matching files"
    : workflow || startup
    ? "run `lessons recall <file…>` through the verified entry before edits, including when native feedback is unavailable"
    : "the edit hook shows its rule before you change a matching file";
  const hiddenNote = shown.length < matching.length
    ? `\n${matching.length - shown.length} more lessons match; ${workflow || startup || managedPhase !== undefined ? recall : "the edit hook shows each before its file changes, or run `spec.ts lessons recall <file…>`"}.`
    : "";
  const coverage = phaseEntry === undefined || shown.length < matching.length ? "Partial" : "Complete";
  const heading = `### Project lessons for this phase's files (${matching.length} match, most-seen first)`;
  return `${heading}\n${coverage} pointer list. Linked lessons in docs/specs/_ledger/<file> — ${recall}.\n${shown.join("\n")}${hiddenNote}`;
}
