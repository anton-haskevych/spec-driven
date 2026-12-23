import { workerHosts } from "./crew/worker-hosts";
import { afterStartup } from "./crew/coordinator-start";
import { boardOutput, parseBoardArgs } from "./board";
import { boardMe, loadObservedBoardInputs } from "../board/load";
import { buildBoard } from "../board/lanes";
import { continueCrew, CONTINUE_USAGE } from "./crew/continue";
import { CREW_RELEASE_USAGE, crewRelease } from "./crew/release";
import { setPaused } from "./crew/pause";
import { directCrew } from "./crew/direct";
import { systemCrewDeps } from "../crew/deps";
import { ownSessionId } from "../sessions/own";
import { callerContext } from "../runtime/caller-context";
import { CREW_TICK_USAGE, crewTick } from "./crew/tick";
import { crewLaunch } from "./crew/launch";
import { CREW_LAUNCH_USAGE } from "./crew/launch-request";
import { CREW_MESSAGE_USAGE, messageFromClaude } from "./crew/message";
import { CREW_CHECK_USAGE, crewCheck } from "./crew/check";
import { CREW_WAIT_USAGE, crewWait } from "./crew/wait";
import { CREW_OVERSEER_USAGE, CREW_START_USAGE, crewOverseer, crewStart } from "./crew/overseer";

interface CrewAction {
  usage: string;
  run(projectDir: string, args: readonly string[]): string | Promise<string>;
}

const ACTIONS: Record<string, CrewAction> = {
  overseer: { usage: CREW_OVERSEER_USAGE, run: (dir, args) => crewOverseer(dir, args) },
  continue: { usage: CONTINUE_USAGE, run: (dir, args) => continueCrew(dir, args) },
  release: { usage: CREW_RELEASE_USAGE, run: (dir, args) => crewRelease(dir, args) },
  start: { usage: CREW_START_USAGE, run: (dir, args) => crewStart(dir, args) },
  wait: { usage: CREW_WAIT_USAGE, run: (dir, args) => crewWait(dir, args) },
  check: { usage: CREW_CHECK_USAGE, run: (dir, args) => crewCheck(dir, args) },
  launch: { usage: CREW_LAUNCH_USAGE, run: (dir, args) => crewLaunch(dir, args) },
  message: { usage: CREW_MESSAGE_USAGE, run: (dir, args) => messageFromClaude(dir, args) },
  tick: { usage: CREW_TICK_USAGE, run: (dir, args) => crewTick(dir, args) },
};

export const CREW_USAGE = Object.values(ACTIONS)
  .map((action) => action.usage)
  .join(" | ");

export function crewCommand(projectDir: string, args: readonly string[], execute?: (command: string[]) => Promise<string>): string | Promise<string> {
  const [name, ...rest] = args;
  if (name && ["start", "continue", "release", "tick", "launch", "message", "direct", "pause", "resume", "handoff"].includes(name) && !callerContext()) {
    const deps = systemCrewDeps(workerHosts);
    const sessions = deps.liveSessions();
    const actor = sessions.ok && sessions.value.find(s => s.sessionId === ownSessionId(deps.env));
    if (!actor || actor.status !== "busy" || actor.parkedJobId || actor.cwd !== projectDir)
      return "crew: active root in the selected checkout required";
  }
  if (name === "start") return afterStartup(projectDir, rest, crewStart(projectDir, rest));
  if (name === "resume") return afterStartup(projectDir, rest, setPaused(projectDir, name, rest));
  if (name === "board") return observeBoard(projectDir, rest);
  if (name === "pause" || name === "handoff") return setPaused(projectDir, name, rest);
  if (name === "direct" && execute) return directCrew(projectDir, rest, systemCrewDeps(workerHosts), execute);
  const action = name !== undefined && Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : undefined;
  return action ? action.run(projectDir, rest) : `usage: ${CREW_USAGE}`;
}

async function observeBoard(root: string, args: string[]) {
  const parsed = parseBoardArgs(args, true);
  if (typeof parsed === "string") return parsed;
  const deps = systemCrewDeps(workerHosts);
  const now = deps.now();
  const read = await loadObservedBoardInputs(root, { local: parsed.local, ownSessionId: ownSessionId(deps.env) }, deps, now);
  return boardOutput(read.ok ? { ok: true, value: buildBoard(read.value, now, boardMe(root, deps.runner)) } : read, parsed, true);
}
