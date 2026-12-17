import { pendingLaunches } from "../../crew/ordinary-picks";
import { crewRuntime } from "./runtime";
import { crewHost } from "../../runtime/crew-host";
import { heldClaims } from "../../claims/held";
import { gitAt } from "../../core/git";
import { closeOutLine } from "../../crew/close-out";
import { closeOut } from "../../crew/close-out-run";
import { listRunFiles, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { parseRunFile } from "../../crew/run-state";
import { loadAgents } from "../../sessions/agents";

export const CREW_CHECK_USAGE = "crew check <id>";

export function crewCheck(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps()): string {
  const [id, ...extra] = args;
  if (id === undefined || extra.length > 0) return `usage: ${CREW_CHECK_USAGE}`;
  const runs = listRunFiles(projectDir, deps.runner);
  if (!runs.ok) return `crew check: ${runs.reason}`;
  const matches = runs.value.flatMap(({ store }) => {
    const text = store.read() ?? "";
    const run = parseRunFile(text);
    return run.launched.filter(row => row.id === id).map(entry => ({ store, text, run, entry }));
  });
  if (matches.length > 1) return "crew check: ambiguous job identity";
  const match = matches[0];
  const entry = match?.entry;
  if (!entry) return `crew check: ${id} is not in any run's ## Launched; the overseer closes out only its own sessions`;
  const agents = crewHost()?.agents() ?? loadAgents(deps.runner);
  if (!agents.ok) return `crew check: ${agents.reason}`;
  if (match && deps.machine?.automatic) {
    const verified = pendingLaunches(match.store, match.text, deps, match.run, agents.value, deps.now().toISOString());
    if (!verified || verified.unsafe.has(id)) return "crew check: cannot verify job identity";
  }
  const claims = heldClaims(gitAt(projectDir, deps.runner), deps.liveSessions(), new Map());
  const verdict = closeOut(entry, { agents: agents.value, claims, report: crewRuntime(deps).report, runner: deps.runner });
  return verdict ? closeOutLine(verdict) : `crew check: ${entry.title} is not a launch title`;
}
