import { sessionKey } from "../runtime/identity";
import { isRecent } from "../sessions/list";
import { sameHost } from "../sessions/session-doc";
import type { RuntimeSession, SessionRef } from "../runtime/sessions";
import type { PhaseActivity } from "./activity";
import { ago } from "./cells";
import type { BoardInputs } from "./inputs";
import type { RuntimeBoardInputs } from "./load";
import type { Board, FlightRow } from "./model";
import { runtimeFlightRows } from "./runtime-flight";
import { attachRuntimePrs } from "./runtime-prs";
import type { SessionAttribution } from "./session-attribution";

type Health = Pick<Board["footer"], "observation" | "sessions">;

export interface ObservedBoard extends RuntimeBoardInputs {
  own?: SessionRef;
  attribution: SessionAttribution<RuntimeSession>;
  health: Health;
}

export type BoardView = BoardInputs | ObservedBoard;

function missingCodex(inputs: RuntimeBoardInputs, attribution: ObservedBoard["attribution"], now: Date): boolean {
  const seen = new Set([...attribution.unattributed, ...Array.from(attribution.bySpec.values()).flat()].map(s => sessionKey(s.ref)));
  const missing = (ref: SessionRef) => ref.source.runtime === "codex" && !seen.has(sessionKey(ref));
  return inputs.claims.some(({ claim, status }) => (status === "unknown" || status === "live") && missing(claim.ref))
    || inputs.sessionDocs.some(doc => sameHost(doc.host, inputs.thisHost) && isRecent(doc, now) && missing(doc.ref));
}

export function observationHealth(inputs: RuntimeBoardInputs, attribution: ObservedBoard["attribution"], now: Date): Health {
  const { snapshot, plans: { record, pending } } = inputs;
  const warnings: string[] = [];
  if (record.kind === "read" && !record.live) {
    const age = record.ageMs === undefined ? "unknown age" : `${ago(new Date(0), new Date(record.ageMs))} old`;
    warnings.push(`Board record cached (${age})${record.offline ? " · origin unreachable" : ""}`);
  }
  if (pending) warnings.push(`${pending} pending board ${pending === 1 ? "change" : "changes"} on this machine`);
  const missing = snapshot.coverage.flatMap(({ source, ...coverage }) =>
    coverage.state === "unavailable" ? [`${source.runtime}/${source.key}: ${coverage.reason}`] : []);
  if (inputs.prs !== "local") {
    if (missingCodex(inputs, attribution, now)) missing.push("Some local Codex sessions could not be checked. Parallel work is unconfirmed.");
    if (!snapshot.coverage.length) missing.push("no participating sources");
    if (!inputs.remoteDocuments) warnings.push("Remote claims not checked");
  }
  return { ...(missing.length ? { sessions: missing.join(", ") } : {}), ...(warnings.length ? { observation: warnings } : {}) };
}

export function observedFlights(inputs: ObservedBoard, activity: ReadonlyMap<string, PhaseActivity>): FlightRow[] {
  const flights = attachRuntimePrs(runtimeFlightRows(activity, inputs), inputs);
  return flights.map(({ row, session, claim }): FlightRow => {
    if (inputs.prs === "local" || session.kind === "unobserved") return row;
    if (session.kind === "observed") {
      const { status, changedAt } = session.observation;
      return { ...row, session: { status, since: changedAt } };
    }
    if (session.kind === "remote" && claim) return { ...row, session: { status: "remote", since: claim.claim.claimedAt } };
    return { ...row, session: { status: session.kind === "closed" ? "closed" : "unknown" } };
  });
}
