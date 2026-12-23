import { boardMe, loadObservedBoardInputs } from "../board/load";
import { buildBoard } from "../board/lanes";
import type { CrewDeps } from "../crew/deps";
import { ownSessionId } from "../sessions/own";
import { boardOutput, parseBoardArgs } from "./board";
import { crewsCommand } from "./crew/crew-commands";
import { inCrews, type CrewsAtHand } from "./crew/open-crews";
import { executionDeps } from "./crew/runtime";

export { CREW_USAGE } from "./crew/crew-commands";

type Execute = (command: string[]) => Promise<string>;

export async function crewCommand(projectDir: string, args: readonly string[], execute: Execute, given: CrewsAtHand = {}): Promise<string> {
  const [name, ...rest] = args;
  if (name === "board") return observeBoard(projectDir, rest, given.deps ?? executionDeps());
  return inCrews(projectDir, given, (crews, deps) => crewsCommand(projectDir, args, crews, execute, deps));
}

async function observeBoard(root: string, args: string[], deps: CrewDeps): Promise<string> {
  const parsed = parseBoardArgs(args, true);
  if (typeof parsed === "string") return parsed;
  const now = deps.now();
  const read = await loadObservedBoardInputs(root, { local: parsed.local, ownSessionId: ownSessionId(deps.env) }, deps, now);
  return boardOutput(read.ok ? { ok: true, value: buildBoard(read.value, now, boardMe(root, deps.runner)) } : read, parsed, true);
}
