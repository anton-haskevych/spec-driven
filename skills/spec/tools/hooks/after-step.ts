import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { fileTail, lastContextTokens } from "../sessions/usage";
import { budgetLine, sessionBudgetMemory } from "./context-budget";
import { contextOutput } from "./context-output";
import { newsAtHook, printAndMark } from "./hub-news";

// A transcript that can't be read keeps no news back.
function budgetOf(payload: unknown): string | undefined {
  try {
    return budgetLine(payload, (id) => sessionBudgetMemory(id), (transcript) => lastContextTokens(fileTail(transcript)));
  } catch {
    return undefined;
  }
}

// One process after each step of a session: how full its context is, and what happened to its spec.
if (import.meta.main) {
  try {
    const payload = parseJson(await Bun.stdin.text());
    if (isRecord(payload) && payload.agent_id === undefined && typeof payload.session_id === "string") {
      const budget = budgetOf(payload);
      const telling = await newsAtHook(payload.session_id).catch(() => undefined);
      await printAndMark(contextOutput("PostToolBatch", [budget, telling?.text]), telling);
    }
  } catch {
    // Fail open: both are hints, never a reason to stop a step.
  }
  process.exit(0);
}
