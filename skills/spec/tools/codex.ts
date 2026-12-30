#!/usr/bin/env bun
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { reachOf } from "./commands/crew/arriving-worker";
import { executionDeps } from "./commands/crew/runtime";
import type { Env } from "./core/env";
import { findProjectDir } from "./core/spec-folders";
import type { Workflow } from "./context/overview";
import { runningPlugin, type CrewDeps } from "./crew/deps";
import { printsUsage, runForSession } from "./dispatch";
import { withInstructions } from "./runtime/codex/entry";
import { parseInvocation } from "./runtime/codex/invocation";
import { withCurrentReviewers } from "./runtime/personas";
import { appOf } from "./runtime/identity";
import { inspectCandidate } from "./runtime/package/candidate";
import { ownSessionId } from "./sessions/own";

// Codex's way to the same commands as spec.ts. It says who asks, and what Claude learns while it loads the skill.
export async function runCodexCommand(argv: readonly string[], project: string, deps?: CrewDeps, run = runForSession): Promise<string> {
  const session = callerOf(deps?.env ?? process.env);
  const root = realpathSync(join(import.meta.dir, "../../.."));
  const { command, isBare, revision, hold } = parseInvocation(argv, root);
  if (revision !== undefined) checkRevision(revision, deps?.plugin ?? runningPlugin);
  if (printsUsage(command)) return run(command, project, deps, { hold });
  deps ??= executionDeps();
  if (reachOf(command) !== "nothing") await refuseHelper(session, command, deps);
  if (!isBare) return withCurrentReviewers(await run(command, project, deps, { hold }), command, { project, root, host: "codex" });
  let mode: string | undefined, workflow: Workflow | undefined;
  const said = await run(command, project, deps, { hold, onWorkflow(selected, chosen) { mode = selected; workflow = chosen; } });
  return mode ? withInstructions(said, { mode, project, root, workflow }) : said;
}

// Without a known session no phase and no crew could tell whose command this is.
function callerOf(env: Env): string {
  const session = ownSessionId(env);
  if (session === undefined || appOf(session) !== "codex") throw Error("this environment names no Codex thread, or also a Claude session");
  if (env.CODEX_HOME) throw Error("only the usual Codex home is supported, and CODEX_HOME names another");
  return session;
}

function checkRevision(expected: string, plugin: CrewDeps["plugin"]): void {
  const running = plugin();
  if (!running.ok) throw Error(running.reason);
  if (running.value.revision !== expected) throw Error("this is another package than the revision names. Use the skill path you were given");
}

// A helper has a thread of its own, and what it takes or changes would belong to another session than the one it helps.
// A merge can't be taken back, everything else goes on when Codex doesn't answer.
async function refuseHelper(session: string, command: readonly string[], { hosts }: CrewDeps): Promise<void> {
  const answer = await hosts.codex.isHelper?.(session) ?? { ok: false, reason: "nobody can be asked" };
  if (answer.ok && answer.value) throw Error("a helper only reads. Report back, and the session that started you runs this command");
  if (!answer.ok && command[0] === "pr" && command[1] === "merge") throw Error(`Codex can't say whether this thread is a helper (${answer.reason}). Nothing was merged`);
}

if (import.meta.main) {
  try {
    const argv = Bun.argv.slice(2);
    if (argv.length === 1 && argv[0] === "--assets") {
      const assets = inspectCandidate(join(import.meta.dir, "../../.."));
      if (!assets.ok) throw Error(assets.reason);
      console.log(JSON.stringify(assets.value));
    } else console.log(await runCodexCommand(argv, findProjectDir(process.cwd())));
  } catch (cause) {
    process.exitCode = 1;
    console.log(`native entry: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
