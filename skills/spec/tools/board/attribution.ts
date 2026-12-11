import type { LiveSession } from "../sessions/live";
import type { BoardInputs } from "./inputs";
import { attributeSessionWork, type SessionAttribution } from "./session-attribution";
import { docOf } from "./session-docs";

export type Attribution = SessionAttribution<LiveSession>;

type AttributionInputs = Pick<BoardInputs, "nodes" | "claims" | "workspaces" | "worktreePaths" | "sessionDocs">;

export function attributeSessions(sessions: readonly LiveSession[], inputs: AttributionInputs, focusSpecs: ReadonlySet<string>): Attribution {
  return attributeSessionWork(sessions, inputs, focusSpecs, ({ sessionId }) =>
    inputs.claims.find((held) => held.status !== "remote" && held.claim.sessionId === sessionId)?.claim.spec
    ?? docOf(inputs, sessionId)?.spec);
}
