#!/usr/bin/env bun
import { expandNamedTick } from "./crew/short-command";
import { findProjectDir } from "./core/spec-folders";
import { runForSession } from "./dispatch";

export * from "./dispatch";

async function withStdinArgs(argv: readonly string[]): Promise<readonly string[]> {
  if (argv[0] !== "context" || argv[1] !== "-") return expandNamedTick([...argv]);
  return ["context", await Bun.stdin.text()];
}

if (import.meta.main) {
  try {
    if (process.env.CODEX_THREAD_ID) {
      console.log(`spec: Codex requires the packaged native entry: bun "${import.meta.dir}/codex.ts" <command>`);
      process.exitCode = 1;
    } else {
      const project = findProjectDir(process.cwd());
      console.log(await runForSession(await withStdinArgs(Bun.argv.slice(2)), project));
    }
  } catch (cause) {
    process.exitCode = 1;
    console.log(`spec tools failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
