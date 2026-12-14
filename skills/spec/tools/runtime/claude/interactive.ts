import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import { interactiveTarget, type InteractiveRequest, type InteractiveTarget, type LaunchEvidence } from "../../launch/interactive";
import { terminalPlan, type TerminalPlan } from "../../launch/terminal";
import { inCheckout, prepareClaude } from "./launch";

interface ClaudeLaunchPlan {
  kind: "terminal-plan";
  target: InteractiveTarget;
  terminal: TerminalPlan;
}

export function planClaudeLaunch(request: InteractiveRequest, evidence: LaunchEvidence, env: Env): Result<ClaudeLaunchPlan> {
  if (request.source.runtime !== "claude") return { ok: false, reason: "a Claude launch requires a Claude source" };
  const target = interactiveTarget(request, evidence);
  if (!target.ok) return target;
  const { mode, spec, phase, cwd } = target.value;
  const launch = prepareClaude({ subCommand: mode, spec, target: phase, hold: target.value.mode === "babysit" && target.value.hold }, env);
  if (!launch.ok) return launch;
  const plan = terminalPlan(inCheckout(cwd, launch.value), env);
  if (!plan.ok) return plan;
  return { ok: true, value: { kind: "terminal-plan", target: target.value, terminal: plan.value } };
}
