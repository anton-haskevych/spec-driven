import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { isOffLimits } from "../core/off-limits";
import type { Runner } from "../core/run";

// Tidying asks origin several times and keeps nobody's work, so a session that closes leaves it to a process of its own. One
// that fails is done by the next session that closes.
export function tidyLater(projectDir: string, spec: string, runner: Runner): string {
  if (process.env.NODE_ENV === "test" || isOffLimits(projectDir, runner)) return `join: ${spec} is not tidied from here`;
  Bun.spawn([process.execPath, join(import.meta.dir, "../spec.ts"), "join", spec, "--tidy"], { cwd: projectDir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
  return `Tidying ${spec} in the background`;
}
