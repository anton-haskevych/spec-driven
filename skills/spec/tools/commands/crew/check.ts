import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { closedLaunches } from "../../crew/gather-liveness";
import { askCodex, readRecords } from "../../crew/held-work";
import { judgeLaunch } from "../../crew/settle-launch";
import { describeLiveness } from "../../runtime/liveness";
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

export async function crewCheck(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerReaders)): Promise<string> {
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
    const repository = realpathSync.native(dirname(dirname(dirname(match.store.path))));
    const records = readRecords(repository);
    if (typeof records === "string") return "crew check: " + records;
    const verified = pendingLaunches(match.store, match.text, deps, match.run, agents.value, deps.now().toISOString(), await askCodex(deps, repository, records));
    if (!verified) return "crew check: cannot read this project's crew records";
    const launch = verified.judged.find(row => row.entry.id === id);
    if (!launch) return "crew check: target unavailable";
    const answer = (text: string) => "crew check: " + entry.title + " · " + id + " " + text;
    if (!head && launch.liveness.kind !== "ended") return answer(describeLiveness(launch.liveness) + ". Checked again on the next tick");
    const title = parseLaunchTitle(entry.title);
    if (!sessions.ok || !title) return "crew check: worker sessions or target unavailable";
    const plans = readPlansAt(projectDir, deps, deps.now());
    const folder = resolveSpec(projectDir, title.spec);
    const state = typeof folder === "string" ? undefined : plans.state(folder);
    if (head && typeof folder === "string") return "crew check: " + folder;
    const layouts = new Map(state && [[title.spec, specLayout(state, plans.joined(title.spec)?.spec.specBranch)]]);
    const phaseTasks = (spec: string, phase: string) => plans.joined(spec)?.phases.find(p => p.id === phase)?.tasks;
    if (!head) {
      const judged = judgeLaunch({ deps, root: projectDir, released: closedLaunches(repository),
        world: { states: new Map(state && [[title.spec, state]]), layouts, plans, phaseTasks } }, launch);
      if (typeof judged === "string") return answer(describeLiveness(launch.liveness) + ", but it waits: " + judged);
      const { landed, again, stoodDown } = judged;
      const work = landed.kind === "landed" ? "Its work landed" : landed.kind === "unknown" ? "Cannot tell whether its work landed: " + landed.reason
        : landed.missing === "tasks" ? "Its work is not finished" : "Its work is not merged back";
      return answer(describeLiveness(launch.liveness) + ". " + work + ". The next tick closes it" + (again ? " and offers the phase again" : stoodDown ? ". It was told to stop before it claimed the phase, so only a targeted launch starts it again" : ""));
    }
    const prune = { job: id, head, root: projectDir };
    const checked = closeOut(entry, { prune, agents: agents.value, claims, sessions, plans, layouts, verified: new Map(launch.worker ? [[id, launch.worker]] : []), phaseTasks,
      report: crewRuntime(deps).report, runner: deps.runner });
    return checked ? closeOutLine(checked) : "crew check: target unavailable";
  }
  const verdict = closeOut(entry, { agents: agents.value, claims, report: crewRuntime(deps).report, runner: deps.runner });
  return verdict ? closeOutLine(verdict) : `crew check: ${entry.title} is not a launch title`;
}
