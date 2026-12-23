import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { endedJob, parseAgents, type Agent } from "./agents";

const rosterHold = (reason: string) => ({
  ok: false, reason: reason + " Check claude agents --json --all locally and verify unresolved jobs. Preserve any reservations.",
} as const);

export function ordinaryRoster(text: string): Result<Agent[]> {
  const agents = parseAgents(text);
  const raw = parseJson(text);
  // The display decoder skips unreadable rows. A capacity read must account for every row.
  if (!Array.isArray(raw) || !agents.ok) return rosterHold("Claude roster is not a JSON list.");
  const count = agents.value.length + "/" + raw.length;
  if (agents.value.length !== raw.length) return rosterHold("Claude roster incomplete. Decoded " + count + " rows.");
  if (new Set(agents.value.map(a => a.sessionId)).size !== raw.length) return rosterHold("Duplicate Claude session identities.");
  if (agents.value.some(a => a.kind !== "interactive" && a.kind !== "background")) return rosterHold("Unsupported Claude agent kind.");
  const background = agents.value.filter(a => a.kind === "background");
  if (background.some(a => !a.id) || new Set(background.map(a => a.id)).size !== background.length)
    return rosterHold("Missing or duplicate Claude background job identities.");
  const active = background.filter(a => !endedJob(a));
  if (active.some(a => !a.name)) return rosterHold("A Claude background job has no verifiable name.");
  return agents;
}
