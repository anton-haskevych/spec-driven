#!/usr/bin/env bun
import { expandNamedTick } from "./crew/short-command";
import { findProjectDir } from "./core/spec-folders";
import { runForSession } from "./dispatch";
import { workflowGuide } from "./context/overview";

export * from "./dispatch";

async function answer(argv: string[], project: string): Promise<string> {
  if (argv[0] !== "context" || argv[1] !== "-") return runForSession(expandNamedTick(argv), project);
  let mode: string | undefined;
  const said = await runForSession(["context", await Bun.stdin.text()], project, undefined, { onWorkflow(selected) { mode = selected; } });
  return [mode && workflowGuide(import.meta.dir + "/..", mode), said].filter(Boolean).join("\n\n");
}

if (import.meta.main) {
  try {
    if (process.env.CODEX_THREAD_ID) {
      console.log(`spec: Codex requires the packaged native entry: bun "${import.meta.dir}/codex.ts" <command>`);
      process.exitCode = 1;
    } else {
      const project = findProjectDir(process.cwd());
      console.log(await answer(Bun.argv.slice(2), project));
    }
  } catch (cause) {
    process.exitCode = 1;
    console.log(`spec tools failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
