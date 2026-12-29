import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { launchRequest } from "../launch/request";
import { inCheckout } from "../launch/command-line";
import { prepareClaude, type SessionLaunch } from "../runtime/claude/launch";

// The words of `launch`, as the line that opens a session in that folder.
export function sessionLaunch(projectDir: string, args: readonly string[], env: Env = {}): Result<SessionLaunch> {
  const request = launchRequest(args);
  const launch = request.ok ? prepareClaude(request.value, env) : request;
  return launch.ok ? { ok: true, value: inCheckout(projectDir, launch.value) } : launch;
}
