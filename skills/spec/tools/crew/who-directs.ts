import type { LiveSession } from "../sessions/live";
import { whoseRun, type OverseerVerdict } from "./overseer";

// Both apps can read Claude's list, so a Claude overseer is looked up from Codex too. Nobody can tell for Codex Desktop.
export function whoDirects(recorded: string | undefined, sessions: readonly LiveSession[], ownId: string | undefined): OverseerVerdict {
  const seen = whoseRun(recorded, sessions, ownId);
  return seen.kind === "other" && seen.otherApp ? whoseRun(recorded, sessions, undefined) : seen;
}
