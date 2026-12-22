#!/usr/bin/env bun
import { workerReaders } from "./commands/crew/worker-readers";
import { expandNamedTick } from "./crew/short-command";
import { systemCrewDeps } from "./crew/deps";
import { ownershipCheck } from "./crew/ownership-check";
import { pickupFor } from "./crew/pickup";
import { claudeSessionRef } from "./sessions/session-doc";
import { dispatchLegacy } from "./runtime/legacy-writer";
import { routeClaudeObservation } from "./runtime/claude/paired-observation";
import { routeClaudePickup } from "./runtime/claude/paired-context";
import { dispatchClaude } from "./runtime/claude/published-status";
import { findProjectDir } from "./core/spec-folders";
import { systemRunner } from "./core/run";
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
      const ordinary = () => dispatchLegacy(project, args, systemRunner,
        (assigned, worker) => run(args, project, { assigned, worker }), {
          refusal: ownershipCheck(project, args, claudeSessionRef(process.env), { runner: systemRunner }),
          binding: pickupFor(project, args, systemCrewDeps(workerReaders)),
        });
      const pickup = () => routeClaudePickup(project, args, ordinary);
      console.log(await dispatchClaude(project, args, () => routeClaudeObservation(project, args, pickup)));
    }
  } catch (cause) {
    process.exitCode = 1;
    console.log(`spec tools failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
