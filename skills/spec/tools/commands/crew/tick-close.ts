import { claimFor, isClaimLive } from "../../crew/close-out-run";
import { actionLines, afterCloseOut, nextAction } from "../../crew/tick-step";
import { parseLaunchTitle } from "../../launch/title";
import type { LaunchedEntry } from "../../crew/run-state";
import type { Agent } from "../../sessions/agents";
import type { Retirement } from "../../crew/retirement";
import type { Report, TickPorts, TickWorld } from "./tick";

interface ClosedOut {
  removed: Set<string>;
  outcomes: Retirement[];
}

interface CloseContext {
  launched: readonly LaunchedEntry[];
  agents: readonly Agent[];
  world: TickWorld;
  ports: TickPorts;
  at: string;
  report: Report;
}

export function closeOutLaunched({ launched, agents, world, ports, at, report }: CloseContext): ClosedOut {
  const { claims } = world;
  const passed: ClosedOut = { removed: new Set(), outcomes: [] };
  for (const entry of launched) {
    const title = parseLaunchTitle(entry.title);
    if (!title) continue;
    const agent = agents.find((candidate) => candidate.id === entry.id);
    const action = nextAction(title, agent, isClaimLive(claimFor(title, claims)));
    report.forYou.push(...actionLines(entry, action));
    const checked = action.kind === "close-out" ? ports.closeOut(entry, agents, world) : undefined;
    if (!checked) continue;
    const outcome = afterCloseOut(entry, title, checked, agent === undefined, at);
    if (outcome.remove) {
      passed.removed.add(entry.id);
      report.done.push(outcome.lines[0] ?? `Closed out ${entry.title}`);
      report.forYou.push(...outcome.lines.slice(1));
    } else report.forYou.push(...outcome.lines);
    if (outcome.remove && outcome.log && checked.kind === "ok")
      passed.outcomes.push({ entry, log: outcome.log, repeat: !!outcome.relaunch, publication: checked.publication });
  }
  return passed;
}
