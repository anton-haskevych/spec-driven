import { sameSession } from "../runtime/identity";
import { legacyClaudeRef } from "../sessions/own";
import { sessionsByWorkspace } from "../sessions/by-workspace";
import type { LiveSession } from "../sessions/live";
import { claimsOnBoard } from "./flight";
import { flightPrFor } from "./flight-pr";
import type { BoardInputs } from "./inputs";
import { rowKey } from "../core/row-key";
import type { FlightRow, SessionCell } from "./model";

export { linkedPrs, toPrCell } from "./flight-pr";

export function joinFlightRows(rows: readonly FlightRow[], inputs: BoardInputs): FlightRow[] {
  return attachPrs(attachSessions(rows, inputs), inputs);
}

export function attachSessions(rows: readonly FlightRow[], inputs: BoardInputs): FlightRow[] {
  const { sessions } = inputs;
  if (sessions === "local") return [...rows];
  const claims = claimsOnBoard(inputs);
  const byWorkspace = sessions.ok ? sessionsByWorkspace(sessions.value, inputs.workspaces.map((workspace) => workspace.path)) : new Map<string, LiveSession[]>();
  return rows.map((row) => {
    const held = claims.get(rowKey(row));
    if (held?.status === "remote") return { ...row, session: { status: "remote", since: held.claim.claimedAt } };
    if (!sessions.ok) return { ...row, session: { status: "unknown" } };
    if (held?.status === "closed") return { ...row, session: { status: "closed" } };
    const claimant = held && sessions.value.find((session) => sameSession(legacyClaudeRef(session.sessionId), legacyClaudeRef(held.claim.sessionId)));
    if (held && !claimant) return { ...row, session: { status: "unknown" } };
    const latest = claimant ?? (byWorkspace.get(row.workspace ?? "") ?? []).toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
    return latest ? { ...row, session: sessionCell(latest) } : { ...row };
  });
}

export function attachPrs(rows: readonly FlightRow[], inputs: BoardInputs): FlightRow[] {
  return rows.map(flightPrFor(inputs));
}

function sessionCell(session: LiveSession): SessionCell {
  return { status: session.status, since: session.updatedAt.toISOString() };
}
