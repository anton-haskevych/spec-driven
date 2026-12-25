import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { fileTail, lastContextTokens } from "../sessions/usage";
import { LONG_TURN_MS, noteTurnEnd } from "../sync/turn-ended";
import { budgetLine, sessionBudgetMemory } from "./context-budget";
import { contextOutput } from "./context-output";
import { newsAtHook, printAndMark } from "./hub-news";
import { crewsHere } from "./overseer-lines";

// A transcript that can't be read keeps no news back.
function budgetOf(payload: unknown): string | undefined {
  try {
    return budgetLine(payload, (id) => sessionBudgetMemory(id), (transcript) => lastContextTokens(fileTail(transcript)), crewsHere);
  } catch {
    return undefined;
  }
}

// A turn can last for hours.
function noteLongTurn(session: string): void {
  try {
    noteTurnEnd(session, { every: LONG_TURN_MS });
  } catch {
    // The next step asks again.
  }
}

// One process after each step of a session: how full its context is, what happened to its spec, and whether its unsaved work
// should leave.
if (import.meta.main) {
  try {
    const payload = parseJson(await Bun.stdin.text());
    if (isRecord(payload) && payload.agent_id === undefined && typeof payload.session_id === "string") {
      noteLongTurn(payload.session_id);
      const budget = budgetOf(payload);
      const telling = await newsAtHook(payload.session_id).catch(() => undefined);
      await printAndMark(contextOutput("PostToolBatch", [budget, telling?.text]), telling);
    }
  } catch {
    // Fail open: both are hints, never a reason to stop a step.
  }
  process.exit(0);
}
