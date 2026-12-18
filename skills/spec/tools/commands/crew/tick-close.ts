import { sectionLines, withSection, withoutSection } from "../../core/markdown-sections";
import { claimFor, isClaimLive } from "../../crew/close-out-run";
import { actionLines, afterCloseOut, finalPrMoment, nextAction } from "../../crew/tick-step";
import { parseLaunchTitle } from "../../launch/title";
import type { LaunchedEntry, RunFile } from "../../crew/run-state";
import type { Agent } from "../../sessions/agents";
import type { Retirement } from "../../crew/retirement";
import type { Report, TickPorts, TickWorld } from "./tick";

interface ClosedOut {
  removed: Set<string>;
  outcomes: Retirement[];
  final?: string;
  delivered?: string;
}

interface CloseContext {
  launched: readonly LaunchedEntry[];
  agents: readonly Agent[];
  world: TickWorld;
  ports: TickPorts;
  at: string;
  report: Report;
  blocked: boolean;
}

export function closeOutLaunched({ launched, agents, world, ports, at, report, blocked }: CloseContext): ClosedOut {
  const { claims } = world;
  const passed: ClosedOut = { removed: new Set(), outcomes: [] };
  const moments = new Map<string, string>();
  for (const entry of launched) {
    const title = parseLaunchTitle(entry.title);
    if (!title) continue;
    const agent = agents.find((candidate) => candidate.id === entry.id);
    const action = nextAction(title, agent, isClaimLive(claimFor(title, claims)));
    report.forYou.push(...actionLines(entry, action));
    const checked = action.kind === "close-out" ? ports.closeOut(entry, agents, world) : undefined;
    if (!checked) continue;
    const outcome = afterCloseOut(entry, title, checked, agent === undefined, at);
    const moment = finalPrMoment(title, checked, world.layouts.get(title.spec));
    if (outcome.remove && checked.kind === "ok" && title.sub === "babysit" && title.group === "default")
      passed.delivered = title.spec;
    if (moment && outcome.remove) moments.set(title.spec, moment);
    if (outcome.remove) {
      passed.removed.add(entry.id);
      report.done.push(outcome.lines[0] ?? `Closed out ${entry.title}`);
      report.forYou.push(...outcome.lines.slice(1));
    } else report.forYou.push(...outcome.lines);
    if (outcome.remove && outcome.log) passed.outcomes.push({ entry, log: outcome.log, repeat: !!outcome.relaunch });
  }
  for (const [spec, moment] of moments) {
    const outstanding = launched.some(entry => {
      const title = parseLaunchTitle(entry.title);
      return title?.spec === spec && title.sub === "execute" && !passed.removed.has(entry.id)
        && world.layouts.get(spec)?.finalPr?.phases.some(p => p.id === title.phase);
    });
    if (!blocked && !outstanding) {
      passed.final = spec;
      report.forYou.push(moment);
    }
  }
  return passed;
}


const PENDING = "Pending final PR";

export function finalDelivery(input: { text: string; run: RunFile; passed: ClosedOut; report: Report }, world: TickWorld) {
  const { text, run, passed, report } = input;
  const spec = run.spec;
  if (!spec) return { text, pending: false };
  if (passed.delivered === spec) return { text: withoutSection(text, PENDING), pending: false };
  if (passed.final === spec) return { text: withSection(text, PENDING, [spec]), pending: true };
  if (!sectionLines(text, PENDING).length) return { text, pending: false };
  if (!run.launched.length && run.state === "running") {
    const ready = world.layouts.get(spec)?.finalPr?.phases.every(p => p.done);
    report.forYou.push(ready ? `PR moment: ${spec} final PR` : "Check the changed plan before continuing final PR delivery.");
  }
  return { text, pending: true };
}
