#!/usr/bin/env bun
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { expandNamedTick } from "./crew/short-command";
import { findProjectDir } from "./core/spec-folders";
import { runForSession } from "./dispatch";
import { briefingStep, deliverCrew, WITH_GUIDE } from "./context/crew-delivery";
import { deliverExecution } from "./context/execute-delivery";
import { withWorkflow } from "./context/overview";
import { contextCommand } from "./context/request";
import { personaBindings, withCurrentReviewers } from "./runtime/personas";
import type { CrewDeps } from "./crew/deps";

// Claude shows a skill's command output whole up to this many characters, and of a longer one only the first 2 KB.
const SHOWN_WHOLE = 30_000, ROOM_FOR_WARNINGS = 1_000, ROOM = SHOWN_WHOLE - ROOM_FOR_WARNINGS;

export async function runClaudeCommand(argv: string[], project: string, deps?: CrewDeps, typed = () => Bun.stdin.text()): Promise<string> {
  const root = realpathSync(join(import.meta.dir, "../../.."));
  const place = { project, root, host: "claude" } as const;
  const skill = join(root, "skills/spec");
  if (argv[0] === "crew" && argv[1] === "overseer" && argv.includes(WITH_GUIDE)) return briefed(skill, argv.filter(word => word !== WITH_GUIDE), project, deps);
  if (argv[0] !== "context" || argv[1] !== "-") return withCurrentReviewers(await runForSession(expandNamedTick(argv), project, deps), argv, place);
  const request = await typed();
  let mode: string | undefined, execution: string | undefined;
  const said = await runForSession(["context", request], project, deps, { onWorkflow(selected, workflow) {
    mode = selected;
    if (!workflow || !("job" in workflow)) return;
    const { front, pack } = deliverExecution(skill, workflow, { room: ROOM });
    execution = front;
    return pack;
  } });
  if (mode === undefined) return said;
  if (mode === "oversee-crew") return [said, briefingStep(skill, contextCommand([request]).args)].filter(Boolean).join("\n\n");
  const reviewers = mode === "review" ? personaBindings(place, true) : undefined;
  if (reviewers && !reviewers.ok) throw Error(reviewers.reason);
  const room = ROOM - (reviewers?.value.length ?? 0);
  return [withWorkflow(said, skill, mode, { execution, room }), reviewers?.value].filter(Boolean).join("\n\n");
}

// The briefing that loading the skill asked for, with what its role has to do.
async function briefed(skill: string, argv: readonly string[], project: string, deps?: CrewDeps): Promise<string> {
  let front: string | undefined;
  const said = await runForSession(argv, project, deps, { onWorkflow(_, workflow) {
    if (workflow && "crew" in workflow) front = deliverCrew(skill, workflow, { room: ROOM });
  } });
  return [front, said].filter(Boolean).join("\n\n");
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
