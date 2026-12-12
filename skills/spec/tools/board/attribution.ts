import type { LiveSession } from "../sessions/live";
import type { BoardInputs } from "./inputs";
import { attributeSessionWork, type SessionAttribution } from "./session-attribution";
import { legacyClaudeRef } from "../sessions/own";
import { docOf, localClaim } from "./session-docs";

export type Attribution = SessionAttribution<LiveSession>;

type AttributionInputs = Pick<BoardInputs, "nodes" | "claims" | "workspaces" | "worktreePaths" | "sessionDocs" | "thisHost">;

export function attributeSessions(sessions: readonly LiveSession[], inputs: AttributionInputs, focusSpecs: ReadonlySet<string>): Attribution {
  return attributeSessionWork(sessions, inputs, focusSpecs, ({ sessionId }) => {
    const ref = legacyClaudeRef(sessionId);
    return localClaim(inputs, ref)?.spec ?? docOf(inputs, ref)?.spec;
  });
}
