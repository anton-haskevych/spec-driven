import { outlineMarkdown } from "../core/markdown";
import { notesForPhase } from "../core/in-flight";
import { lastPark } from "../core/park";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { ReadySet } from "../ready/ready-set";
import { renderReadySet } from "../ready/render";
import type { Playbook } from "../playbook/playbooks";
import { renderPlaybooks } from "../playbook/render";
import type { Lesson } from "../lessons/project-ledger";
import { lessonsForFiles, pointToLesson } from "../lessons/recall";
import { codeMapForPhase } from "./code-map";
import { parseLedgerIndex, rowsForPhase } from "./ledger-scope";
import { renderStatusTable } from "./status-table";
import { clip, kilobytes } from "./text";
import type { HeldPhases } from "../claims/live";
import { exactPhase } from "./select-phase";
import { firstUnheld } from "./held-phases";
import type { PackReferences } from "./references";
import { pilotAllows, type LocalPilot } from "../runtime/workflow-capabilities";
import { inFlightBlock } from "./in-flight";

export interface PackInput {
  state: SpecState;
  doctor: string;
  lessons: readonly Lesson[];
  relations: string;
  ready: ReadySet;
  held: HeldPhases;
  playbooks: readonly Playbook[];
  settings?: string;
  stale?: string;
  workflow?: LocalPilot;
}

const PHASE_ENTRY_LIMIT = 8000;
const SMALL_FILE_LIMIT = 3000;
const LEDGER_LIMIT = 6000;
const PROJECT_LESSONS_LIMIT = 3000;
const PLAYBOOKS_LIMIT = 3000;
const PATH_LIKE = /^[\w@.{}-]+(\/[\w@.{}*-]+)+$/;
const TASK_PHASE_NOTE = "Task phase (code: false): follow execute.md → Task phases. No recon, preflight or TDD; tick each item with its evidence.";

function nextChunk({ state, ready, held, workflow }: PackInput): string {
  if (workflow) {
    const phase = workflow.phase && exactPhase(state.phases, workflow.phase);
    if (!phase) return "Requested phase unavailable. Stop and check the target.";
    const waiting = ready.waiting.some((row) => row.phase.id === phase.id);
    const status = phase.done ? "complete" : waiting ? "waiting" : "ready";
    const heading = workflow.mode === "resume" && status === "ready" ? "Next chunk" : "Requested phase";
    const items = status === "ready" ? phase.summary?.nextRun ?? [] : [];
    return [
      `### ${heading}: Phase ${phase.id} — ${phase.name} (${status})`,
      ...parkLine(state, phase.id, workflow), ...items.map((item) => `- ${item}`),
    ].join("\n");
  }
  const { phase: next, skipped } = firstUnheld(state.spec.name, ready.ready, held);
  const skippedLine = skipped.length > 0 ? `\nSkipped: ${skipped.join(", ")}` : "";
  return next
    ? `### Next chunk: Phase ${next.id} — ${next.name}\n${[...parkLine(state, next.id), ...(next.summary?.nextRun ?? []).map((item) => `- ${item}`)].join("\n")}${skippedLine}`
    : `### Next chunk\n${nextChunkAbsent(ready, skipped)}`;
}

export function resumePack(input: PackInput): string {
  const { state, doctor, relations, ready, playbooks, settings, stale, workflow } = input;
  return [
    "Covers the Stage A reads (progress.md, phase entries, in-flight notes). Do not re-read those files, except an in-flight note listed by path instead of shown.",
    ...staleLine(stale, workflow),
    ...optionalLine(settings),
    `### Status table\n${renderStatusTable(state)}`,
    `### Ready set\n${renderReadySet(ready)}`,
    inFlightBlock(state.spec.dir, state.inFlight ?? []),
    nextChunk(input),
    ...playbooksBlock(playbooks),
    `### Related specs\n${relations}`,
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

export function executePack(input: PackInput, phase: PhaseState, pickNote: string, references: PackReferences): string {
  const { state, doctor, lessons, relations } = input;
  const notes = state.inFlight ?? [];
  const own = notesForPhase(notes, phase.id, phase.edges.pr);
  return [
    "Covers execute §0.2–§0.3: the picked phase, its ledger rows, its code-map rows, CLAUDE.md and its in-flight notes. Do not re-read those files, except an in-flight note listed by path instead of shown.",
    `Picked: Phase ${phase.id} — ${phase.name} (${pickNote})`,
    ...parkLine(state, phase.id, input.workflow),
    ...staleLine(input.stale, input.workflow),
    ...optionalLine(input.settings),
    ...(phase.code ? [] : [TASK_PHASE_NOTE]),
    `### Ready set\n${renderReadySet(input.ready)}`,
    `### Phase entry (${phase.pointer})\n${clip(phase.entry ?? "(missing)", PHASE_ENTRY_LIMIT, phase.pointer)}`,
    ledgerBlock(references.ledgerIndex, phase.id),
    codeMapBlock(references.codeMap, phase.entry ?? ""),
    projectLessonsBlock(lessons, phase.entry ?? "", input.workflow),
    `### CLAUDE.md\n${clip(references.instructions ?? "(missing)", SMALL_FILE_LIMIT, "CLAUDE.md")}`,
    ...playbooksBlock(input.playbooks),
    stableReferencesBlock(references.stable),
    `### Related specs\n${relations}`,
    inFlightBlock(state.spec.dir, own, notes.filter((note) => !own.includes(note))),
    `### Doctor\n${doctor}`,
  ].join("\n\n");
}

function nextChunkAbsent(ready: ReadySet, skipped: readonly string[]): string {
  if (skipped.length > 0) return `Every ready phase is in flight in another session: ${skipped.join(", ")}.`;
  return ready.waiting.length > 0 ? "No phase is ready; see the ready set." : "All phases complete — see pr-opening.md for the PR gate.";
}

function parkLine(state: SpecState, phaseId: string, workflow?: LocalPilot): string[] {
  const park = lastPark(state.inFlight ?? [], phaseId);
  if (!park) return [];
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

function playbooksBlock(playbooks: readonly Playbook[]): string[] {
  return playbooks.length > 0 ? [clip(renderPlaybooks(playbooks), PLAYBOOKS_LIMIT, "docs/specs/_playbook/")] : [];
}

function ledgerBlock(index: string | undefined, phaseId: string): string {
  if (index === undefined) return "### Ledger\n(no ledger/INDEX.md)";
  const { rows, unparsed } = parseLedgerIndex(index);
  const matching = rowsForPhase(rows, phaseId);
  const shown = withinBudget(matching.map((row) => row.line), LEDGER_LIMIT);
  const hiddenNote = shown.length < matching.length
    ? `\n${matching.length - shown.length} more [general] rows apply; scan ledger/INDEX.md if this phase touches their topic.`
    : "";
  const unparsedNote = unparsed > 0 ? `\n${unparsed} rows use another format; scan ledger/INDEX.md for them.` : "";
  const body = shown.length > 0 ? shown.join("\n") : "(no rows apply)";
  const heading = `### Ledger rows for phase ${phaseId} (${matching.length} of ${rows.length} apply; load-bearing and phase rows first)`;
  return `${heading}\nOpen only the entries this chunk needs.\n${body}${hiddenNote}${unparsedNote}`;
}

function withinBudget(lines: readonly string[], budget: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    if (used + line.length > budget) break;
    kept.push(line);
    used += line.length + 1;
  }
  return kept;
}

function codeMapBlock(codeMap: string | undefined, phaseEntry: string): string {
  if (codeMap === undefined) return "### Code map\n(no code-map.md)";
  const slice = codeMapForPhase(codeMap, phaseEntry);
  const label = slice.filtered ? "rows this phase names" : "no rows matched this phase; full table";
  return `### Code map (${label})\n${clip(slice.rows.join("\n") || "(empty)", SMALL_FILE_LIMIT, "code-map.md")}`;
}

function stableReferencesBlock(references: PackReferences["stable"]): string {
  const present = references.map(({ name, text }) => `- ${name} (${kilobytes(text)})`);
  return `### Read now (not inlined)\n${present.length > 0 ? present.join("\n") : "(none)"}`;
}

function projectLessonsBlock(lessons: readonly Lesson[], phaseEntry: string, workflow?: LocalPilot): string {
  const paths = outlineMarkdown(phaseEntry).codeSpans.map((span) => span.code).filter((code) => PATH_LIKE.test(code));
  const matching = lessonsForFiles(lessons, paths);
  if (matching.length === 0) return "### Project lessons for this phase's files (docs/specs/_ledger)\n(none match the files this phase names)";
  const shown = withinBudget(matching.map(pointToLesson), PROJECT_LESSONS_LIMIT);
  const recall = workflow
    ? "run `lessons recall <file…>` through the verified entry before edits, including when native feedback is unavailable"
    : "the edit hook shows its rule before you change a matching file";
  const hiddenNote = shown.length < matching.length
    ? `\n${matching.length - shown.length} more lessons match; ${workflow ? recall : "the edit hook shows each before its file changes, or run `spec.ts lessons recall <file…>`"}.`
    : "";
  const heading = `### Project lessons for this phase's files (${matching.length} match, most-seen first)`;
  return `${heading}\nEach is docs/specs/_ledger/<file>; ${recall}.\n${shown.join("\n")}${hiddenNote}`;
}
