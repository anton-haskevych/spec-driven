import { gitAt, gitCommonDir } from "../../core/git";
import { isCoordinated } from "../../crew/coordinator-turn";
import type { CrewDeps } from "../../crew/deps";
import { crewOn, type NotMoved, type ProjectCrews } from "../../crew/project-crews";
import { STILL_IN_FILES } from "../../crew/move/old-folder";
import { CREW_TICK_USAGE } from "../../crew/short-command";
import { systemClock } from "../../pr/babysit/poll";
import { isJudgedByClaudesList } from "../../runtime/identity";
import { ownSessionId } from "../../sessions/own";
import { startCoordinator } from "./background-ticks";
import { CHECK_USAGE, checkWorker } from "./check-worker";
import { ANSWER_USAGE, answerForCrew, ASK_USAGE, askForCrew } from "./crew-questions";
import { DIRECT_USAGE, directWork } from "./direct-crew";
import { GIVE_UP_USAGE, giveUpWorker } from "./give-up-worker";
import { CREW_LAUNCH_USAGE } from "./launch-request";
import { launchWorker } from "./launch-worker";
import { MESSAGE_USAGE, messageWorker } from "./message-worker";
import { executionDeps } from "./runtime";
import { CONTINUE_USAGE, continueShipping, RELEASE_USAGE, releaseFinished } from "./ship-crew";
import { OVERSEER_USAGE, showCrew } from "./show-crew";
import { changeCrew, START_CREW_USAGE, startOrTakeOver } from "./start-crew";
import { tickCrew } from "./tick-crew";
import { WAIT_USAGE, waitForCrew } from "./wait-crew";

// Every `crew` command but `crew board`, which looks at no crew.

export const CREW_USAGE = [OVERSEER_USAGE, CONTINUE_USAGE, RELEASE_USAGE, START_CREW_USAGE, "crew pause | resume | handoff [--spec <spec>]", WAIT_USAGE, CHECK_USAGE,
  CREW_LAUNCH_USAGE, MESSAGE_USAGE, GIVE_UP_USAGE, CREW_TICK_USAGE, DIRECT_USAGE, ASK_USAGE, ANSWER_USAGE].join(" | ");

const LOOKS = ["overseer", "check"];
const CHANGES = ["start", "continue", "release", "tick", "launch", "message", "direct", "pause", "resume", "handoff", "ask", "answer", "give-up"];

export async function crewsCommand(root: string, args: readonly string[], crews: ProjectCrews, execute: (command: string[]) => Promise<string>, deps: CrewDeps = executionDeps()): Promise<string> {
  const [name = "", ...rest] = args;
  const own = ownSessionId(deps.env);
  // Codex's own entry has seen that its thread is no helper. Claude is asked here.
  if (CHANGES.includes(name) && (own === undefined || isJudgedByClaudesList(own))) {
    const sessions = deps.liveSessions();
    const actor = sessions.ok && sessions.value.find(({ sessionId }) => sessionId === own);
    if (!actor || actor.status !== "busy" || actor.parkedJobId) return "crew: active root in the selected checkout required";
    if (actor.cwd !== root) return `crew: ${wrongFolder(actor.cwd, root, crews, deps)}`;
  }
  if (crews.notMoved && [...LOOKS, ...CHANGES].includes(name)) return `crew ${name}: ${crews.notMoved.why}${nextStep(name, rest, crews.notMoved)}`;
  switch (name) {
    case "overseer": return showCrew(root, rest, crews, deps);
    case "check": return checkWorker(root, rest, crews, deps);
    case "wait": return waitForCrew(root, rest, crews, { ...deps, clock: systemClock });
    case "start": return withScheduling(crews, rest, deps, await startOrTakeOver(root, rest, crews, deps));
    case "resume": return withScheduling(crews, rest, deps, changeCrew(name, rest, crews, deps));
    case "tick": return withScheduling(crews, rest, deps, await tickCrew(root, rest, crews, deps));
    case "pause": case "handoff": return changeCrew(name, rest, crews, deps);
    case "launch": return launchWorker(root, rest, crews, deps);
    case "message": return messageWorker(root, rest, crews, deps);
    case "give-up": return giveUpWorker(root, rest, crews, deps);
    case "release": return releaseFinished(root, rest, crews, deps);
    case "continue": return continueShipping(root, rest, crews, deps);
    case "direct": return directWork(root, rest, crews, deps, execute);
    case "ask": return askForCrew(rest, crews, deps);
    case "answer": return answerForCrew(rest, crews, deps);
    default: return `usage: ${CREW_USAGE}`;
  }
}

// A crew belongs to its clone, so any folder of that one will do.
function wrongFolder(own: string, root: string, { commonDir }: ProjectCrews, { runner }: CrewDeps): string {
  const theirs = gitCommonDir(gitAt(own, runner)), isSameClone = theirs.ok && theirs.value === commonDir;
  return `this chat works in ${own}, and this command was run in ${root}. ${isSameClone ? `Run it in ${own}` : `Start this session in ${root}`}`;
}

// The rows of this clone are empty until its old files are moved, so no command can answer from them.
function nextStep(name: string, args: readonly string[], { why, waits }: NotMoved): string {
  if (waits) return " Next: crew wait";
  // A command that changes something has just tried to move them, and says why it couldn't. Files nobody can read are no
  // better after a tick.
  if (!LOOKS.includes(name) || why !== STILL_IN_FILES) return "";
  const at = args.indexOf("--spec");
  return ` Next: crew tick --no-launch${at < 0 ? "" : ` --spec ${args[at + 1]}`}. Then run this again, whatever the tick says`;
}

// Whoever brings a crew to work makes sure that somebody keeps ticking for it. The command's own answer stays the last line,
// because that is the one an overseer goes by.
function withScheduling(crews: ProjectCrews, args: readonly string[], deps: CrewDeps, said: string): string {
  const { hub, store } = crews;
  const now = deps.now().getTime();
  startCoordinator(hub, now);
  const at = args.indexOf("--spec");
  const run = crewOn(store.read(), crews, at < 0 ? undefined : args[at + 1]);
  const isScheduled = run?.state === "running" && run.overseer === ownSessionId(deps.env) && isCoordinated(hub, now);
  return isScheduled ? `Routine scheduling is on. New workers start by themselves, also after this reply. PRs and approvals stay with the overseer.\n${said}` : said;
}
