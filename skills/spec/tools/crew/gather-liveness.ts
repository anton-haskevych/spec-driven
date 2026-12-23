import { doubted, livenessOf } from "../runtime/liveness";
import type { HostReading, HostSnapshot } from "../runtime/worker-host";
import { callerContext } from "../runtime/caller-context";
import { ownSessionId } from "../sessions/own";
import type { CrewDeps } from "./deps";

const ownClaudeSession = (deps: Pick<CrewDeps, "env">) => callerContext() ? undefined : ownSessionId(deps.env);

// A session that can't find itself in the list, in a sandbox for example, can't conclude anything from who is missing.
export function blindness(claude: HostSnapshot, deps: Pick<CrewDeps, "env">): string | undefined {
  const own = ownClaudeSession(deps);
  if (!own) return;
  const { sessionId, facts } = claude.of(own);
  return sessionId === own && livenessOf(facts).kind === "running" ? undefined
    : "the Claude session list does not show this session";
}

// A list from the wrong home shows none of the others.
export function distrusted({ of, listed, incomplete }: HostSnapshot, unread: string): HostSnapshot {
  const doubt = ({ turnEnded, ...reading }: HostReading): HostReading => {
    const facts = reading.facts.runtime === "claude" ? doubted(reading.facts, unread) : reading.facts;
    return { ...reading, facts, ...(facts === reading.facts && turnEnded && { turnEnded }) };
  };
  return { of: id => doubt(of(id)), listed: listed.map(doubt), ...(incomplete && { incomplete }) };
}
