import type { AsyncRunner, RunOptions, Runner, RunResult } from "../../core/run";
import type { StartRequest } from "../worker-host";

// `claude stop` must end the shells a background session started, so its exit hands none over.
export async function inBackground(run: AsyncRunner["run"], cwd: string, args: readonly string[]): Promise<RunResult> {
  const options: RunOptions = { cwd, env: { CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF: "1" }, timeoutMs: 60_000 };
  return run(["claude", "--bg", ...args], options);
}

export function claudeVersion(runner: Runner): string | undefined {
  const { code, stdout } = runner.run(["claude", "--version"]);
  return code === 0 ? stdout.trim().split(/\s+/)[0] : undefined;
}

export function startArguments({ title, permissions, brief, prompt }: StartRequest, flags: readonly string[]): string[] {
  return ["-n", title, ...flags, ...(permissions === "bypass" ? ["--permission-mode", "bypassPermissions"] : []),
    ...(brief === undefined ? [] : ["--append-system-prompt-file", brief]), prompt];
}

// `--session-id` is ignored with `--bg`, so the id is read back from `backgrounded · <id> · <name>`;
// the first launch after the service was down prints `Starting background service…` above it.
export function parseBackgrounded(stdout: string): { id: string; name: string } | undefined {
  const match = /^backgrounded · (\S+) · (.+)$/m.exec(stdout);
  return match?.[1] && match[2] ? { id: match[1], name: match[2].trim() } : undefined;
}
