import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { inCheckout, prepareClaude, type SessionLaunch } from "../runtime/claude/launch";
import { launchRequest, terminalWord } from "./request";

export { LAUNCH_USAGE } from "./request";
export { claudeFlags, shellQuote, type SessionLaunch } from "../runtime/claude/launch";

export function sessionLaunch(projectDir: string, args: readonly string[], env: Env = {}): Result<SessionLaunch> {
  const request = launchRequest(args);
  if (!request.ok) return request;
  if (!terminalWord(projectDir)) return { ok: false, reason: "invalid checkout path" };
  const launch = prepareClaude(request.value, env);
  return launch.ok ? { ok: true, value: inCheckout(projectDir, launch.value) } : launch;
}
