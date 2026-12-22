import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { currentReadings } from "../../crew/held-work";
import { launchFacts } from "../../crew/worker-facts";
import { describeLiveness, livenessOf } from "../../runtime/liveness";
import { workerReaders } from "./worker-readers";
import { fullCommit } from "../../core/commit";
import { readPlansAt } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { parseLaunchTitle } from "../../launch/title";
import { resolveSpec } from "../../core/spec-folders";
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

export const CREW_CHECK_USAGE = "crew check <id> [--verified-prune <head>]";

export function crewCheck(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerReaders)): string {
  const [id, ...extra] = args;
  const [flag, head] = extra;
  if (!id || (extra.length && (extra.length !== 2 || flag !== "--verified-prune" || !head || !fullCommit(head) || !deps.machine?.automatic))) return `usage: ${CREW_CHECK_USAGE}`;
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
  const sessions = deps.liveSessions();
  const claims = heldClaims(gitAt(projectDir, deps.runner), sessions, new Map());
  if (match && deps.machine?.automatic) {
    const verified = pendingLaunches(match.store, match.text, deps, match.run, agents.value, deps.now().toISOString());
    if (!verified) return "crew check: cannot read this project's crew records";
    if (!head && !agents.value.some(agent => agent.id === id)) {
      const gone = livenessOf(launchFacts(currentReadings(deps, realpathSync.native(dirname(dirname(dirname(match.store.path))))), entry));
      return "crew check: " + entry.title + " · " + id + " " + describeLiveness(gone)
        + (gone.kind === "ended" ? ". It holds no slot, and its row is history" : ". Checked again on the next tick");
    }
    if (verified.unsafe.has(id)) return "crew check: cannot verify job identity";
    const title = parseLaunchTitle(entry.title);
    if (!sessions.ok || !title) return "crew check: worker sessions or target unavailable";
    const plans = readPlansAt(projectDir, deps, deps.now());
    const folder = resolveSpec(projectDir, title.spec);
    if (typeof folder === "string") return "crew check: " + folder;
    const layouts = new Map([[title.spec, specLayout(plans.state(folder), plans.joined(title.spec)?.spec.specBranch)]]);
    const prune = head ? { job: id, head, root: projectDir } : undefined;
    const checked = closeOut(entry, { prune, agents: agents.value, claims, sessions, plans, layouts, verified: verified.verified,
      phaseTasks: (spec, phase) => plans.joined(spec)?.phases.find(p => p.id === phase)?.tasks,
      report: crewRuntime(deps).report, runner: deps.runner });
    return checked ? closeOutLine(checked) : "crew check: target unavailable";
  }
  const verdict = closeOut(entry, { agents: agents.value, claims, report: crewRuntime(deps).report, runner: deps.runner });
  return verdict ? closeOutLine(verdict) : `crew check: ${entry.title} is not a launch title`;
}
