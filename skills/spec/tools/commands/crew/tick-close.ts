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
    report.forYou.push(...actionLines(entry, action));
    const checked = action.kind === "close-out" ? ports.closeOut(entry, agents, world) : undefined;
    if (!checked) continue;
    const outcome = afterCloseOut(entry, title, checked, agent === undefined, at);
    if (outcome.remove && outcome.log && checked.kind === "ok") {
      passed.push({ lines: outcome.lines, outcome: { entry, log: outcome.log, repeat: !!outcome.relaunch, publication: checked.publication } });
    } else report.forYou.push(...outcome.lines);
  }
  return passed;
}
