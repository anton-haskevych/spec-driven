import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile, writeAtomically } from "../core/session-state";

// Fixed in code, no setting: Anton's lines (docs/specs/safe-to-close/ledger/decision-context-nudge-returns.md).
export const WARN_AT = 500_000;
export const HANDOFF_AT = 700_000;
export const CONTEXT_TAG = "spec-driven context:";
// In steps. One step can hold several tool calls.
const REMIND_EVERY = 8;

export interface BudgetState {
  warned: boolean;
  stepsOver: number;
}

export const FRESH: BudgetState = { warned: false, stepsOver: 0 };

export interface BudgetMemory {
  read(): BudgetState;
  write(state: BudgetState): void;
}

export interface BudgetResponse {
  output?: string;
  next?: BudgetState;
}

// Two hooks at once can lose a count between them: at worst a reminder comes early or late. No lock.
export function budgetResponse(tokens: number | undefined, state: BudgetState): BudgetResponse {
  if (tokens === undefined) return {};
  if (tokens < WARN_AT) return isFresh(state) ? {} : { next: FRESH };
  if (tokens < HANDOFF_AT) return state.warned ? {} : { output: warnLine(tokens), next: { ...state, warned: true } };
  const stepsOver = state.stepsOver + 1;
  const next = { warned: true, stepsOver };
  const reminder = (stepsOver - 1) / REMIND_EVERY + 1;
  return Number.isInteger(reminder) ? { output: handoffLine(tokens, reminder), next } : { next };
}

export function budgetLine(payload: unknown, memoryFor: (sessionId: string) => BudgetMemory, tokensOf: (transcript: string) => number | undefined): string | undefined {
  if (!isRecord(payload) || payload.agent_id !== undefined) return undefined;
  const { session_id: sessionId, transcript_path: transcript } = payload;
  if (typeof sessionId !== "string" || typeof transcript !== "string") return undefined;

  const memory = memoryFor(sessionId);
  const { output, next } = budgetResponse(tokensOf(transcript), memory.read());
  if (next) memory.write(next);
  return output;
}

export function sessionBudgetMemory(sessionId: string, dir = tmpdir()): BudgetMemory {
  const file = sessionStateFile("context-budget", sessionId, { dir });
  return { read: () => readState(file), write: (state) => writeAtomically(file, JSON.stringify(state)) };
}

function isFresh(state: BudgetState): boolean {
  return !state.warned && state.stepsOver === 0;
}

const ROLES = "Overseer: rotate instead (SKILL.md → Session lifecycle). Already handing off: carry on. Prep or create: write the spec here; never move create to a new session.";

function warnLine(tokens: number): string {
  return `${CONTEXT_TAG} ~${thousands(tokens)} tokens (warns at 500K; hand-off line 700K). Stopping-rule signal (execute.md §8): finish and commit the unit you're on, start no new chunk, then run /spec handoff. ${ROLES}`;
}

function handoffLine(tokens: number, reminder: number): string {
  const again = reminder > 1 ? ` (reminder ${reminder})` : "";
  return `${CONTEXT_TAG} ~${thousands(tokens)} tokens, past the 700K hand-off line (execute.md §8)${again}. Start no new unit. If the one you're on is more than a few steps from green, write what's left into the phase's hand-off note instead of finishing it. Then run /spec handoff. ${ROLES}`;
}

function thousands(tokens: number): string {
  return `${Math.round(tokens / 1000)}K`;
}

function readState(file: string): BudgetState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(parsed) || typeof parsed.warned !== "boolean" || typeof parsed.stepsOver !== "number") return FRESH;
    return { warned: parsed.warned, stepsOver: parsed.stepsOver };
  } catch {
    return FRESH;
  }
}
