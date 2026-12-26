import { gitAt, gitCommonDir } from "../../core/git";
import type { WorkflowEntry } from "../../context/overview";
import { isCoordinated } from "../../crew/coordinator-turn";
import { crewAction, type CrewAction } from "../../crew/crew-actions";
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
import { INSTRUCTIONS_USAGE, showInstructions } from "./instructions";
import { CREW_LAUNCH_USAGE } from "./launch-request";
import { launchWorker } from "./launch-worker";
import { MESSAGE_USAGE, messageWorker } from "./message-worker";
import { NOTE_USAGE, noteForCrew } from "./note";
import { ROTATE_USAGE, rotateCrew } from "./rotate";
import { executionDeps } from "./runtime";
import { CONTINUE_USAGE, continueShipping, RELEASE_USAGE, releaseFinished } from "./ship-crew";
import { OVERSEER_USAGE, showCrew } from "./show-crew";
import { changeCrew, START_CREW_USAGE, startOrTakeOver } from "./start-crew";
import { tickCrew } from "./tick-crew";
import { WAIT_USAGE, waitForCrew } from "./wait-crew";

interface Asked extends WorkflowEntry {
  root: string;
  args: readonly string[];
  crews: ProjectCrews;
  deps: CrewDeps;
  execute(command: string[]): Promise<string>;
}

interface Command {
  usage: string;
  run(asked: Asked): string | Promise<string>;
}

const STATE_USAGE = "crew pause | resume | handoff [--spec <spec>]";

// Every `crew` command but `crew board`, which looks at no crew. One that is in the table and not here doesn't compile.
const COMMANDS: Record<Exclude<CrewAction, "board">, Command> = {
  overseer: { usage: OVERSEER_USAGE, run: ({ root, args, crews, deps, onWorkflow }) => showCrew(root, args, crews, deps, onWorkflow) },
  note: { usage: NOTE_USAGE, run: ({ root, args, crews, deps }) => noteForCrew(root, args, crews, deps) },
  instructions: { usage: INSTRUCTIONS_USAGE, run: ({ root, args, crews, deps }) => showInstructions(root, args, crews, deps) },
  rotate: { usage: ROTATE_USAGE, run: ({ root, args, crews, deps }) => rotateCrew(root, args, crews, deps) },
  continue: { usage: CONTINUE_USAGE, run: ({ root, args, crews, deps }) => continueShipping(root, args, crews, deps) },
  release: { usage: RELEASE_USAGE, run: ({ root, args, crews, deps }) => releaseFinished(root, args, crews, deps) },
  start: { usage: START_CREW_USAGE, run: async ({ root, args, crews, deps }) => withScheduling(crews, args, deps, await startOrTakeOver(root, args, crews, deps)) },
  pause: { usage: STATE_USAGE, run: ({ args, crews, deps }) => changeCrew("pause", args, crews, deps) },
  resume: { usage: STATE_USAGE, run: ({ args, crews, deps }) => withScheduling(crews, args, deps, changeCrew("resume", args, crews, deps)) },
  handoff: { usage: STATE_USAGE, run: ({ args, crews, deps }) => changeCrew("handoff", args, crews, deps) },
  wait: { usage: WAIT_USAGE, run: ({ root, args, crews, deps }) => waitForCrew(root, args, crews, { ...deps, clock: systemClock }) },
  check: { usage: CHECK_USAGE, run: ({ root, args, crews, deps }) => checkWorker(root, args, crews, deps) },
  launch: { usage: CREW_LAUNCH_USAGE, run: ({ root, args, crews, deps }) => launchWorker(root, args, crews, deps) },
  message: { usage: MESSAGE_USAGE, run: ({ root, args, crews, deps }) => messageWorker(root, args, crews, deps) },
  "give-up": { usage: GIVE_UP_USAGE, run: ({ root, args, crews, deps }) => giveUpWorker(root, args, crews, deps) },
  tick: { usage: CREW_TICK_USAGE, run: async ({ root, args, crews, deps }) => withScheduling(crews, args, deps, await tickCrew(root, args, crews, deps)) },
  direct: { usage: DIRECT_USAGE, run: ({ root, args, crews, deps, execute }) => directWork(root, args, crews, deps, execute) },
  ask: { usage: ASK_USAGE, run: ({ args, crews, deps }) => askForCrew(args, crews, deps) },
  answer: { usage: ANSWER_USAGE, run: ({ args, crews, deps }) => answerForCrew(args, crews, deps) },
};

export const CREW_USAGE = [...new Set(Object.values(COMMANDS).map(({ usage }) => usage))].join(" | ");

export async function crewsCommand(root: string, args: readonly string[], crews: ProjectCrews, execute: Asked["execute"], deps: CrewDeps = executionDeps(), onWorkflow?: Asked["onWorkflow"]): Promise<string> {
  const [given, ...rest] = args;
  const action = crewAction(given);
  if (!action || action.name === "board") return `usage: ${CREW_USAGE}`;
  const { name, facts } = action;
  const inactive = facts.changes ? notActiveHere(root, crews, deps) : undefined;
  if (inactive) return `crew: ${inactive}`;
  if (crews.notMoved && !facts.worksBeforeTheMove) return `crew ${name}: ${crews.notMoved.why}${nextStep(facts.changes, rest, crews.notMoved)}`;
  return COMMANDS[name].run({ root, args: rest, crews, deps, execute, onWorkflow });
}

// Codex's own entry has seen that its thread is no helper. Claude is asked here.
function notActiveHere(root: string, crews: ProjectCrews, deps: CrewDeps): string | undefined {
  const own = ownSessionId(deps.env);
  if (own !== undefined && !isJudgedByClaudesList(own)) return undefined;
  const sessions = deps.liveSessions();
  const actor = sessions.ok && sessions.value.find(({ sessionId }) => sessionId === own);
  if (!actor || actor.status !== "busy" || actor.parkedJobId) return "active root in the selected checkout required";
  return actor.cwd === root ? undefined : wrongFolder(actor.cwd, root, crews, deps);
}

// A crew belongs to its clone, so any folder of that one will do.
function wrongFolder(own: string, root: string, { commonDir }: ProjectCrews, { runner }: CrewDeps): string {
  const theirs = gitCommonDir(gitAt(own, runner)), isSameClone = theirs.ok && theirs.value === commonDir;
  return `this chat works in ${own}, and this command was run in ${root}. ${isSameClone ? `Run it in ${own}` : `Start this session in ${root}`}`;
}

// The rows of this clone are empty until its old files are moved, so no command can answer from them.
function nextStep(changes: boolean, args: readonly string[], { why, waits }: NotMoved): string {
  if (waits) return " Next: crew wait";
  // A command that changes something has just tried to move them, and says why it couldn't. Files nobody can read are no
  // better after a tick.
  if (changes || why !== STILL_IN_FILES) return "";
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
