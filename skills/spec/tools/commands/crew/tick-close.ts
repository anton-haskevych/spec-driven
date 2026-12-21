import { prClaimId } from "../../claims/pr-claim";
import { claimFor, isClaimLive } from "../../crew/close-out-run";
import { actionLines, afterCloseOut, nextAction } from "../../crew/tick-step";
import { parseLaunchTitle } from "../../launch/title";
import type { LaunchedEntry } from "../../crew/run-state";
import type { Agent } from "../../sessions/agents";
import type { Retirement } from "../../crew/retirement";
import type { Report, TickPorts, TickWorld } from "./tick";

export interface ProposedClose {
  outcome: Retirement;
  lines: string[];
}

interface CloseContext {
  launched: readonly LaunchedEntry[];
  agents: readonly Agent[];
  world: TickWorld;
  ports: TickPorts;
  at: string;
  report: Report;
}

export function closeOutLaunched({ launched, agents, world, ports, at, report }: CloseContext) {
  const { claims } = world;
  const passed: ProposedClose[] = [];
  for (const entry of launched) {
    const title = parseLaunchTitle(entry.title);
    if (!title) continue;
    const agent = agents.find((candidate) => candidate.id === entry.id);
    const action = nextAction(title, agent, isClaimLive(claimFor(title, claims)));
    if (action.kind === "wait" && title.sub === "babysit" && title.group && agent?.state === "done"
      && world.verified?.get(entry.id)?.state === "owned" && isClaimLive(claimFor(title, claims))
      && world.plans?.prs(title.spec)?.some(doc => doc.group === title.group && doc.state === "merged"))
      report.forYou.push(entry.title + " held · PR merged, original " + prClaimId(title.group) + " claim release unverified");
    report.forYou.push(...actionLines(entry, action));
    const checked = action.kind === "close-out" ? ports.closeOut(entry, agents, world) : undefined;
    if (!checked) continue;
    if (checked.kind === "ok" && checked.failedStart && world.delegated) {
      report.forYou.push(entry.title + " held · stopped before claim. Check startup before retrying.");
      continue;
    }
    const outcome = afterCloseOut(entry, title, checked, agent === undefined, at);
    if (outcome.remove && outcome.log && checked.kind === "ok") {
      passed.push({ lines: outcome.lines, outcome: { entry, log: outcome.log, repeat: !!outcome.relaunch, publication: checked.publication } });
    } else report.forYou.push(...outcome.lines);
  }
  return passed;
}
