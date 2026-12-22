import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { resolveSpec } from "../../core/spec-folders";
import { listRunFiles, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { closedLaunches } from "../../crew/gather-liveness";
import { askCodex, readRecords } from "../../crew/held-work";
import type { LandedWork } from "../../crew/landed-work";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { parseRunFile } from "../../crew/run-state";
import { judgeLaunch } from "../../crew/settle-launch";
import { parseLaunchTitle } from "../../launch/title";
import { readPlansAt } from "../../plan/read-plans";
import { specLayout } from "../../pr/groups";
import { crewHost } from "../../runtime/crew-host";
import { describeLiveness } from "../../runtime/liveness";
import { loadAgents } from "../../sessions/agents";
import { workerReaders } from "./worker-readers";

export const CREW_CHECK_USAGE = "crew check <id>";

function describeWork(landed: LandedWork): string {
  if (landed.kind === "landed") return "Its work landed";
  if (landed.kind === "unknown") return "Cannot tell whether its work landed: " + landed.reason;
  return landed.missing === "tasks" ? "Its work is not finished" : "Its work is not merged back";
}

// What the next tick would do with one launch. It changes nothing.
export async function crewCheck(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerReaders)): Promise<string> {
  const [id, ...extra] = args;
  if (!id || extra.length) return `usage: ${CREW_CHECK_USAGE}`;
  const runs = listRunFiles(projectDir, deps.runner);
  if (!runs.ok) return `crew check: ${runs.reason}`;
  const matches = runs.value.flatMap(({ store }) => {
    const text = store.read() ?? "";
    const run = parseRunFile(text);
    return run.launched.filter(row => row.id === id).map(entry => ({ store, text, run, entry }));
  });
  if (matches.length > 1) return "crew check: ambiguous job identity";
  const [match] = matches;
  if (!match) return `crew check: ${id} is not in any run's ## Launched; the overseer closes out only its own sessions`;
  const { store, text, run, entry } = match;
  const agents = crewHost()?.agents() ?? loadAgents(deps.runner);
  if (!agents.ok) return `crew check: ${agents.reason}`;
  const repository = realpathSync.native(dirname(dirname(dirname(store.path))));
  const records = readRecords(repository);
  if (typeof records === "string") return "crew check: " + records;
  const pending = pendingLaunches(store, text, deps, run, agents.value, deps.now().toISOString(), await askCodex(deps, repository, records));
  if (!pending) return "crew check: cannot read this project's crew records";
  const launch = pending.judged.find(row => row.entry.id === id);
  const title = parseLaunchTitle(entry.title);
  if (!launch || !title) return "crew check: target unavailable";
  const answer = (line: string) => "crew check: " + entry.title + " · " + id + " " + describeLiveness(launch.liveness) + line;
  if (launch.liveness.kind !== "ended") return answer(". Checked again on the next tick");
  const plans = readPlansAt(projectDir, deps, deps.now());
  const folder = resolveSpec(projectDir, title.spec);
  const state = typeof folder === "string" ? undefined : plans.state(folder);
  const world = { plans, states: new Map(state && [[title.spec, state]]),
    layouts: new Map(state && [[title.spec, specLayout(state, plans.joined(title.spec)?.spec.specBranch)]]),
    phaseTasks: (spec: string, phase: string) => plans.joined(spec)?.phases.find(p => p.id === phase)?.tasks };
  const judged = judgeLaunch({ deps, root: projectDir, released: closedLaunches(repository), world }, launch);
  if (typeof judged === "string") return answer(", but it waits: " + judged);
  const next = judged.again ? " and offers the phase again"
    : judged.stoodDown ? ". It was told to stop before it claimed the phase, so only a targeted launch starts it again" : "";
  return answer(". " + describeWork(judged.landed) + ". The next tick closes it" + next);
}
