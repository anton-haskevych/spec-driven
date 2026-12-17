import { lstatSync, realpathSync } from "node:fs";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { checkoutPath } from "../launch/request";
import { parseAgents, type Agent } from "./agents";

const rosterHold = (reason: string) => ({
  ok: false, reason: reason + " Check claude agents --json --all locally and verify unresolved jobs. Preserve any reservations.",
} as const);

export function capacityRoster(text: string, agents = parseAgents(text)): Result<Agent[]> {
  return checkedRoster(text, agents, true);
}

export function ordinaryRoster(text: string): Result<Agent[]> {
  return checkedRoster(text, parseAgents(text), false);
}

function checkedRoster(text: string, agents: Result<Agent[]>, requireWorkspace: boolean): Result<Agent[]> {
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
  const active = background.filter(a => a.state !== "done" && a.state !== "stopped");
  const unknown = active.filter(a => !a.state || a.state === "unknown").length;
  const missing = !requireWorkspace ? 0 : active.filter(a => {
    try { return !checkoutPath(a.cwd) || !lstatSync(realpathSync.native(a.cwd)).isDirectory(); }
    catch { return true; }
  }).length;
  const malformed = agents.value.some((a, i) => a.kind === "background"
    && (!a.state || (a.state === "unknown" && raw[i].state !== "unknown")));
  if (missing || (requireWorkspace && malformed)) {
    const blocked = active.filter(a => a.state === "blocked").length;
    const noPid = active.filter(a => a.pid === undefined).length;
    return rosterHold("Decoded " + count + " Claude roster rows. Unresolved background jobs " + active.length
      + " (blocked " + blocked + ", unknown state " + unknown + ", unavailable directories " + missing
      + ", without a PID " + noPid + "). A missing PID or directory does not prove completion.");
  }
  if (active.some(a => !a.name)) return rosterHold("A Claude background job has no verifiable name.");
  return agents;
}
