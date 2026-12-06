import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { fileTail, lastContextTokens } from "../sessions/usage";

// Fixed in code, no setting: Anton's lines (docs/specs/safe-to-close/ledger/decision-context-nudge-returns.md).
export const WARN_AT = 500_000;
export const HANDOFF_AT = 700_000;
export const CONTEXT_TAG = "spec-driven context:";
const REMIND_EVERY = 10;

export interface BudgetState {
  warned: boolean;
  callsOver: number;
}

export const FRESH: BudgetState = { warned: false, callsOver: 0 };

export interface BudgetMemory {
  read(): BudgetState;
  write(state: BudgetState): void;
}

export interface BudgetResponse {
  output?: string;
  next?: BudgetState;
}

// Parallel tool calls can lose a count between them: at worst a reminder comes early or late. No lock.
export function budgetResponse(tokens: number | undefined, state: BudgetState): BudgetResponse {
  if (tokens === undefined) return {};
  if (tokens < WARN_AT) return isFresh(state) ? {} : { next: FRESH };
  if (tokens < HANDOFF_AT) return state.warned ? {} : { output: warnLine(tokens), next: { ...state, warned: true } };
  const callsOver = state.callsOver + 1;
  const next = { warned: true, callsOver };
  const reminder = (callsOver - 1) / REMIND_EVERY + 1;
  return Number.isInteger(reminder) ? { output: handoffLine(tokens, reminder), next } : { next };
}

export function contextBudgetResponse(payload: unknown, memoryFor: (sessionId: string) => BudgetMemory, tokensOf: (transcript: string) => number | undefined): string | undefined {
  if (!isRecord(payload) || payload.agent_id !== undefined) return undefined;
  const { session_id: sessionId, transcript_path: transcript } = payload;
  if (typeof sessionId !== "string" || typeof transcript !== "string") return undefined;

  const memory = memoryFor(sessionId);
  const { output, next } = budgetResponse(tokensOf(transcript), memory.read());
  if (next) memory.write(next);
  return output ? JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: output } }) : undefined;
}

export function sessionBudgetMemory(sessionId: string, dir = tmpdir()): BudgetMemory {
  const file = sessionStateFile("context-budget", sessionId, { dir });
  return { read: () => readState(file), write: (state) => writeAtomically(file, JSON.stringify(state)) };
}

function isFresh(state: BudgetState): boolean {
  return !state.warned && state.callsOver === 0;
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
    if (!isRecord(parsed) || typeof parsed.warned !== "boolean" || typeof parsed.callsOver !== "number") return FRESH;
    return { warned: parsed.warned, callsOver: parsed.callsOver };
  } catch {
    return FRESH;
  }
}

if (import.meta.main) {
  try {
    const raw = await Bun.stdin.text();
    const payload: unknown = raw.trim() ? JSON.parse(raw) : undefined;
    const response = contextBudgetResponse(payload, (sessionId) => sessionBudgetMemory(sessionId), (transcript) => lastContextTokens(fileTail(transcript)));
    if (response) console.log(response);
  } catch {
    // Fail open: a budget note is a hint, never a reason to stop a tool call.
  }
  process.exit(0);
}
