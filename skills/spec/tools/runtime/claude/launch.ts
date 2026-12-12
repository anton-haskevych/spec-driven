import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import { terminalWord, type LaunchRequest } from "../../launch/request";
import { launchTitle } from "../../launch/title";

export interface ClaudeCommand {
  title: string;
  prompt: string;
  command: string;
  model?: string;
  effort?: string;
}

export interface SessionLaunch extends ClaudeCommand {
  projectDir: string;
  shellLine: string;
}

const QUALIFIED_SKILL = "/spec-driven:spec";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export function prepareClaude(request: LaunchRequest, env: Env): Result<ClaudeCommand> {
  const { subCommand, spec, target, hold } = request;
  const settings = launchSettings(env);
  if (!settings.ok) return settings;

  const title = launchTitle(spec, subCommand, target);
  const prompt = [QUALIFIED_SKILL, subCommand, spec, target, hold ? "hold" : undefined].filter(Boolean).join(" ");
  const flags = claudeFlags(settings.value).map((word, index) => index % 2 === 0 ? word : shellQuote(word));
  const command = ["claude", "-n", shellQuote(title), ...flags, shellQuote(prompt)].join(" ");
  return { ok: true, value: { title, prompt, command, ...settings.value } };
}

export function inCheckout(projectDir: string, launch: ClaudeCommand): SessionLaunch {
  return { ...launch, projectDir, shellLine: `cd ${shellQuote(projectDir)} && ${launch.command}` };
}

function launchSettings(env: Env): Result<Pick<SessionLaunch, "model" | "effort">> {
  const model = env.SPEC_LAUNCH_MODEL?.trim();
  if (model && (model.startsWith("-") || !terminalWord(model))) return { ok: false, reason: "invalid SPEC_LAUNCH_MODEL" };
  const effort = env.SPEC_LAUNCH_EFFORT?.trim().toLowerCase();
  if (effort && !EFFORTS.includes(effort)) return { ok: false, reason: `SPEC_LAUNCH_EFFORT must be one of ${EFFORTS.join(", ")}, not ${effort}` };
  return { ok: true, value: { ...(model ? { model } : {}), ...(effort ? { effort } : {}) } };
}

export function claudeFlags(launch: Pick<SessionLaunch, "model" | "effort">): string[] {
  return [...(launch.model ? ["--model", launch.model] : []), ...(launch.effort ? ["--effort", launch.effort] : [])];
}

export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
