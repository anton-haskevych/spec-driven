#!/usr/bin/env bun
import { dispatchForSession } from "./commands/crew/arriving-worker";
import { expandNamedTick } from "./crew/short-command";
import { localProgressOr } from "./runtime/claude/local-progress";
import { dispatchClaude } from "./runtime/claude/published-status";
import { findProjectDir } from "./core/spec-folders";
import { run } from "./dispatch";

export * from "./dispatch";

async function withStdinArgs(argv: readonly string[]): Promise<readonly string[]> {
  if (argv[0] !== "context" || argv[1] !== "-") return expandNamedTick([...argv]);
  return ["context", await Bun.stdin.text()];
}

if (import.meta.main) {
  try {
    if (process.env.CODEX_THREAD_ID) {
      console.log("spec: Codex requires the packaged native entry; legacy dispatch is unavailable");
      process.exitCode = 1;
    } else {
      const project = findProjectDir(process.cwd());
      const args = await withStdinArgs(Bun.argv.slice(2));
      const ordinary = () => dispatchForSession(project, args, (given) => run(args, project, given));
      console.log(await dispatchClaude(project, args, () => localProgressOr(project, args, ordinary)));
    }
  } catch (cause) {
    process.exitCode = 1;
    console.log(`spec tools failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
