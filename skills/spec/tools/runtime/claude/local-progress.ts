import { buildRuntimeBoard } from "../../board/runtime-board";
import { localListWithFallback, observationRequest, observeProject } from "../../commands/observe";
import { contextCommand } from "../../context/request";
import type { Env } from "../../core/env";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { CLAUDE_CODE_SOURCE, claudeSessionRef } from "../../sessions/session-doc";

function commandFor(argv: readonly string[]) {
  if (argv[0] !== "context") return;
  const { mode, args } = contextCommand(argv.slice(1));
  if (mode === "list" && args[0] === "in" && args[1] === "flight") return ["list", "flight", ...args.slice(2)];
  if (mode === "list" && args[0] === "needs" && args[1] === "you") return ["list", "you", ...args.slice(2)];
  return mode === "status" || mode === "list" ? [mode, ...args] : undefined;
}

export interface LocalReader {
  runner: Runner;
  asyncRunner: AsyncRunner;
  env: Env;
}
const here: LocalReader = { runner: systemRunner, asyncRunner: systemAsyncRunner, env: process.env };

// `status` and `list` with --local read this checkout and write nothing. Everything else is an ordinary command.
export async function localProgressOr(cwd: string, args: readonly string[], ordinary: () => Promise<string>, { runner, asyncRunner, env } = here): Promise<string> {
  const command = commandFor(args);
  if (!command?.includes("--local")) return ordinary();
  const parsed = observationRequest(command);
  if (!parsed.ok) throw Error(parsed.reason);
  if (parsed.value.kind === "published-status") throw Error("Use published status");
  const readers = { runner, asyncRunner, now: new Date(), own: claudeSessionRef(env), readers: [], legacySource: CLAUDE_CODE_SOURCE, buildRuntimeBoard };
  const result = command[0] === "list" && command.length === 2
    ? await localListWithFallback(cwd, readers) : await observeProject(cwd, parsed.value, readers);
  if (!result.ok) throw Error("Local progress unavailable: " + result.reason);
  return result.value;
}
