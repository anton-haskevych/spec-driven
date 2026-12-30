#!/usr/bin/env bun
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { expandNamedTick } from "./crew/short-command";
import { findProjectDir } from "./core/spec-folders";
import { runForSession } from "./dispatch";
import { deliverExecution } from "./context/execute-delivery";
import { withWorkflow } from "./context/overview";
import { personaBindings, withCurrentReviewers } from "./runtime/personas";
import type { CrewDeps } from "./crew/deps";

// Claude shows a skill's command output whole up to this many characters, and of a longer one only the first 2 KB.
const SHOWN_WHOLE = 30_000, ROOM_FOR_WARNINGS = 1_500;

export async function runClaudeCommand(argv: string[], project: string, deps?: CrewDeps): Promise<string> {
  const root = realpathSync(join(import.meta.dir, "../../.."));
  const place = { project, root, host: "claude" } as const;
  if (argv[0] !== "context" || argv[1] !== "-") return withCurrentReviewers(await runForSession(expandNamedTick(argv), project, deps), argv, place);
  const skill = join(root, "skills/spec");
  let mode: string | undefined, execution: string | undefined;
  const said = await runForSession(["context", await Bun.stdin.text()], project, deps, { onWorkflow(selected, workflow) {
    mode = selected;
    if (!workflow) return;
    const { front, pack } = deliverExecution(skill, workflow, { room: SHOWN_WHOLE - ROOM_FOR_WARNINGS });
    execution = front;
    return pack;
  } });
  if (mode === undefined) return said;
  const reviewers = mode === "review" ? personaBindings(place, true) : undefined;
  if (reviewers && !reviewers.ok) throw Error(reviewers.reason);
  return [withWorkflow(said, skill, mode, execution), reviewers?.value].filter(Boolean).join("\n\n");
}

if (import.meta.main) {
  try {
    if (process.env.CODEX_THREAD_ID) {
      console.log(`spec: Codex requires the packaged native entry: bun "${import.meta.dir}/codex.ts" <command>`);
      process.exitCode = 1;
    } else {
      const project = findProjectDir(process.cwd());
      console.log(await runClaudeCommand(Bun.argv.slice(2), project));
    }
  } catch (cause) {
    process.exitCode = 1;
    console.log(`spec tools failed: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
