import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import type { ChatCrew, ChatCrews } from "../crew/overseer/crews-of-chat";
import { rotationDue } from "../crew/rules/rotation-due";
import { moveOrder } from "./overseer-lines";

// Fixed in code, no setting: Anton's lines (docs/specs/safe-to-close/ledger/decision-context-nudge-returns.md).
export const WARN_AT = 500_000;
export const HANDOFF_AT = 700_000;
export const CONTEXT_TAG = "spec-driven context:";
// In steps. One step can hold several tool calls.
const REMIND_EVERY = 8;

export interface BudgetState {
  warned: boolean;
  stepsOver: number;
  // The app summarized this chat while it ran a crew. Its count is low again, and it has to move all the same.
  summarized?: true;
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
  const next = { warned: true, stepsOver: state.stepsOver + 1 }, reminder = reminderAt(next);
  return Number.isInteger(reminder) ? { output: handoffLine(tokens, reminder), next } : { next };
}

const reminderAt = ({ stepsOver }: BudgetState) => (stepsOver - 1) / REMIND_EVERY + 1;

const TRIES_AGAIN_MS = 60 * 60_000;

// An overseer has nothing to hand off. It moves its crew, and it isn't told again while a move is under way or just failed.
function moveResponse(tokens: number | undefined, state: BudgetState, isDue: boolean, directs: readonly ChatCrew[], now: number): BudgetResponse {
  if (!isDue) return state.stepsOver ? { next: { ...state, stepsOver: 0 } } : {};
  const crews = directs.filter(({ triedAt }) => triedAt === undefined || now - triedAt >= TRIES_AGAIN_MS);
  if (!crews.length) return {};
  const next = { ...state, stepsOver: state.stepsOver + 1 };
  const since = state.summarized ? SUMMARIZED : `~${thousands(tokens ?? 0)} tokens. Finish the decision you are on.`;
  return Number.isInteger(reminderAt(next)) ? { output: `${CONTEXT_TAG} ${moveOrder(crews, since)}`, next } : { next };
}

const SUMMARIZED = "This conversation was summarized. Don't act on the summary.";

// What a chat that directs these crews reads right after the app summarized it.
export function afterSummary(directs: readonly ChatCrew[], memory: BudgetMemory): string {
  memory.write({ warned: false, stepsOver: 1, summarized: true });
  return `${CONTEXT_TAG} ${moveOrder(directs, SUMMARIZED)}`;
}

type CrewsOf = (sessionId: string) => ChatCrews | undefined;

export function budgetLine(payload: unknown, memoryFor: (sessionId: string) => BudgetMemory, tokensOf: (transcript: string) => number | undefined, crewsOf: CrewsOf = () => undefined): string | undefined {
  if (!isRecord(payload) || payload.agent_id !== undefined) return undefined;
  const { session_id: sessionId, transcript_path: transcript } = payload;
  if (typeof sessionId !== "string" || typeof transcript !== "string") return undefined;

  const memory = memoryFor(sessionId), state = memory.read(), tokens = tokensOf(transcript), window = windowIn(payload);
  const isDue = state.summarized === true || rotationDue({ ...(tokens !== undefined && { tokens }), ...(window !== undefined && { window }) });
  // Most steps of most sessions need no look at the crews.
  const crews = isDue || (tokens ?? 0) >= WARN_AT ? crewsOf(sessionId) : undefined;
  if (!crews?.directs.length && crews?.left.length) return undefined;
  const { output, next } = crews?.directs.length ? moveResponse(tokens, state, isDue, crews.directs, Date.now()) : budgetResponse(tokens, state);
  if (next) memory.write(next);
  return output;
}

function windowIn({ context_window: window }: Record<string, unknown>): number | undefined {
  return isRecord(window) && typeof window.context_window_size === "number" ? window.context_window_size : undefined;
}

export function sessionBudgetMemory(sessionId: string, dir = tmpdir()): BudgetMemory {
  const file = sessionStateFile("context-budget", sessionId, { dir });
  return { read: () => readState(file), write: (state) => writeAtomically(file, JSON.stringify(state)) };
}

function isFresh(state: BudgetState): boolean {
  return !state.warned && state.stepsOver === 0 && !state.summarized;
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
    return { warned: parsed.warned, stepsOver: parsed.stepsOver, ...(parsed.summarized === true && { summarized: true }) };
  } catch {
    return FRESH;
  }
}
