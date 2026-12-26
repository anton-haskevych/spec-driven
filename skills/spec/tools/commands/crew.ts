import { displayBoard } from "./display-board";
import type { WorkflowEntry } from "../context/overview";
import type { CrewDeps } from "../crew/deps";
import { boardOutput, parseBoardArgs } from "./board";
import { crewsCommand } from "./crew/crew-commands";
import { inCrews, type CrewsAtHand } from "./crew/open-crews";
import { executionDeps } from "./crew/runtime";

export { CREW_USAGE } from "./crew/crew-commands";

type Execute = (command: string[]) => Promise<string>;

export async function crewCommand(projectDir: string, args: readonly string[], execute: Execute, given: CrewsAtHand & WorkflowEntry = {}): Promise<string> {
  const [name, ...rest] = args;
  if (name === "board") return observeBoard(projectDir, rest, given.deps ?? executionDeps());
  return inCrews(projectDir, given, (crews, deps) => crewsCommand(projectDir, args, crews, execute, deps, given.onWorkflow));
}

async function observeBoard(root: string, args: string[], deps: CrewDeps): Promise<string> {
  const parsed = parseBoardArgs(args, true);
  if (typeof parsed === "string") return parsed;
  const read = await displayBoard(root, parsed, { ...deps, now: deps.now(), codexReader: deps.hosts.codex.sessions });
  return boardOutput(read, parsed, true);
}
