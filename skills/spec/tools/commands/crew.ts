import { displayBoard } from "./display-board";
import type { WorkflowEntry } from "../context/overview";
import type { CrewDeps } from "../crew/deps";
import { boardOutput, parseBoardArgs } from "./board";
import { crewsCommand } from "./crew/crew-commands";
import type { ProjectCrews } from "../crew/project-crews";
import { inCrews, type CrewsAtHand } from "./crew/open-crews";
import { executionDeps } from "./crew/runtime";

export { CREW_USAGE } from "./crew/crew-commands";

type Execute = (command: string[]) => Promise<string>;

export async function crewCommand(projectDir: string, args: readonly string[], execute: Execute, given: CrewsAtHand & WorkflowEntry = {}): Promise<string> {
  const [name, ...rest] = args;
  const deps = given.deps ?? executionDeps();
  if (name === "board") return observeBoard(projectDir, rest, deps);
  const act = (crews: ProjectCrews) => crewsCommand(projectDir, args, crews, execute, deps, given.onWorkflow);
  return given.crews ? act(given.crews) : inCrews(projectDir, deps, act);
}

async function observeBoard(root: string, args: string[], deps: CrewDeps): Promise<string> {
  const parsed = parseBoardArgs(args, true);
  if (typeof parsed === "string") return parsed;
  const { runner, asyncRunner, claudeHome, env } = deps;
  const read = await displayBoard(root, parsed, {
    runner, asyncRunner, claudeHome, env, now: deps.now(),
    get codexReader() { return deps.hosts.codex.sessions; },
  });
  return boardOutput(read, parsed, true);
}
