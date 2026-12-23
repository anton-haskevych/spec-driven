import { questionCommand, QUESTION_USAGE } from "./commands/question";
import { CARD_USAGE, cardCommand } from "./commands/card";
import type { Assignment } from "./crew/assignment";
import type { CrewDeps } from "./crew/deps";
import { contextPack, systemContextDeps } from "./commands/context";
import { parseContextRequest } from "./context/request";
import { doctorCommand, DOCTOR_USAGE } from "./commands/doctor";
import { GATES_USAGE, gatesReport } from "./commands/gates";
import { JOIN_USAGE, joinCommand } from "./commands/join";
import { graphCommand } from "./commands/graph";
import { LAUNCH_USAGE, launchCommand, systemLaunchDeps } from "./commands/launch";
import { lessonsCommand } from "./commands/lessons";
import { BOARD_USAGE, boardCommand, systemBoardDeps } from "./commands/board";
import { CLAIM_USAGE, claimCommand, systemClaimDeps } from "./commands/claim";
import { CREW_USAGE, crewCommand } from "./commands/crew";
import { dispatchForSession } from "./commands/crew/arriving-worker";
import type { CrewsAtHand } from "./commands/crew/open-crews";
import { FOCUS_USAGE, focusCommand } from "./commands/focus";
import { LIST_USAGE, listCommand } from "./commands/list";
import { OWNER_USAGE, ownerCommand } from "./commands/owner";
import { PAGE_USAGE, pageCommand } from "./commands/page";
import { PHASE_USAGE, phaseCommand } from "./commands/phase";
import { playbooksReport } from "./commands/playbooks";
import { PR_USAGE, prCommand } from "./commands/pr";
import { PUBLISH_DOCS_USAGE, publishDocsReport } from "./commands/publish-docs";
import { PUSH_USAGE, pushCommand } from "./commands/push";
import { MERGE_BACK_USAGE, mergeBackReport } from "./commands/merge-back";
import { SYNC_MAIN_USAGE, syncMainReport } from "./commands/sync-main";
import { RESOLVE_DOCS_USAGE, resolveDocsReport } from "./commands/resolve-docs";
import { CLOSE_CHECK_USAGE, closeCheckReport } from "./commands/close-check";
import { READY_USAGE, readyCommand } from "./commands/ready";
import { PLAN_USAGE, planCommand } from "./commands/plan";
import { RECORD_USAGE, recordCommand } from "./commands/record";
import { settingsReport } from "./playbook/settings-report";
import { SESSION_USAGE, sessionCommand } from "./commands/session";
import { SHIP_USAGE, shipCommand } from "./commands/ship";
import { SPEC_STATUS_USAGE, specStatusCommand } from "./commands/spec-status";
import { TREES_USAGE, treesCommand, systemPlaceDeps } from "./commands/trees";
import { findSpecs } from "./core/spec-folders";

export interface Command {
  usage: string;
  run(projectDir: string, args: readonly string[], given: CommandDeps): string | Promise<string>;
}

export interface CommandDeps extends CrewsAtHand {
  // What the crew sent this session here for. Only its first commands have it.
  assignment?: Assignment;
}

export const COMMANDS: Record<string, Command> = {
  doctor: { usage: DOCTOR_USAGE, run: (dir, args) => doctorCommand(dir, args) },
  context: {
    usage: "context <sub-command> <spec-name> [hint]",
    run: (dir, args, { assignment }) => contextPack(dir, parseContextRequest(args, (name) => name === assignment?.spec || findSpecs(dir, name).length > 0),
      { ...systemContextDeps(), ...(assignment && { worker: assignment }) }),
  },
  lessons: { usage: "lessons …", run: lessonsCommand },
  graph: { usage: "graph …", run: graphCommand },
  ready: { usage: READY_USAGE, run: (dir, args) => readyCommand(dir, args) },
  gates: { usage: GATES_USAGE, run: gatesReport },
  list: { usage: LIST_USAGE, run: (dir, args) => listCommand(dir, args, systemBoardDeps()) },
  board: { usage: BOARD_USAGE, run: (dir, args) => boardCommand(dir, args) },
  playbooks: { usage: "playbooks <spec-name>", run: (dir, args) => playbooksReport(dir, args[0]) },
  phase: { usage: PHASE_USAGE, run: (dir, args) => phaseCommand(dir, args) },
  settings: { usage: "settings", run: (dir) => settingsReport(dir) },
  pr: { usage: PR_USAGE, run: (dir, args) => prCommand(dir, args) },
  push: { usage: PUSH_USAGE, run: (dir, args) => pushCommand(dir, args) },
  "publish-docs": { usage: PUBLISH_DOCS_USAGE, run: (dir, args) => publishDocsReport(dir, args) },
  "sync-main": { usage: SYNC_MAIN_USAGE, run: (dir, args) => syncMainReport(dir, args) },
  "resolve-docs": { usage: RESOLVE_DOCS_USAGE, run: (dir, args) => resolveDocsReport(dir, args) },
  "merge-back": { usage: MERGE_BACK_USAGE, run: (dir, args) => mergeBackReport(dir, args) },
  "close-check": { usage: CLOSE_CHECK_USAGE, run: (dir, args) => closeCheckReport(dir, args) },
  claim: { usage: CLAIM_USAGE, run: (dir, args, given) => claimCommand(dir, args, { ...systemClaimDeps(dir, given), assigned: given.assignment !== undefined }) },
  crew: { usage: CREW_USAGE, run: (dir, args, given) => crewCommand(dir, args, (command) => run(command, dir, given), given) },
  focus: { usage: FOCUS_USAGE, run: (dir, args) => focusCommand(dir, args) },
  ship: { usage: SHIP_USAGE, run: (dir, args) => shipCommand(dir, args) },
  session: { usage: SESSION_USAGE, run: (dir, args) => sessionCommand(dir, args) },
  owner: { usage: OWNER_USAGE, run: (dir, args) => ownerCommand(dir, args) },
  "spec-status": { usage: SPEC_STATUS_USAGE, run: (dir, args) => specStatusCommand(dir, args) },
  launch: { usage: LAUNCH_USAGE, run: (dir, args, given) => launchCommand(dir, args, systemLaunchDeps(dir, given)) },
  trees: { usage: TREES_USAGE, run: (dir, args, { assignment }) => treesCommand(dir, args, { ...systemPlaceDeps(), ...(assignment && { assigned: assignment.cwd }) }) },
  record: { usage: RECORD_USAGE, run: (dir, args) => recordCommand(dir, args) },
  join: { usage: JOIN_USAGE, run: (dir, args) => joinCommand(dir, args) },
  plan: { usage: PLAN_USAGE, run: (dir, args) => planCommand(dir, args) },
  question: { usage: QUESTION_USAGE, run: (dir, args) => questionCommand(dir, args) },
  card: { usage: CARD_USAGE, run: (dir, args) => cardCommand(dir, args) },
  page: { usage: PAGE_USAGE, run: (dir, args) => pageCommand(dir, args) },
};

export const USAGE = `usage: bun spec.ts ${Object.values(COMMANDS)
  .map((command) => command.usage)
  .join(" | ")}`;

export async function run(argv: readonly string[], projectDir: string, deps: CommandDeps = {}): Promise<string> {
  const [name, ...args] = argv;
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return USAGE;
  return asksHow(args) ? `usage: bun spec.ts ${command.usage}` : command.run(projectDir, args, deps);
}

const asksHow = (args: readonly string[]) => args.slice(0, 2).includes("--help");
const printsUsage = ([name, ...args]: readonly string[]) => name === undefined || !Object.hasOwn(COMMANDS, name) || asksHow(args);

// A command as a Claude session types it.
export function runForSession(argv: readonly string[], projectDir: string, deps?: CrewDeps, options?: Parameters<typeof dispatchForSession>[4]): Promise<string> {
  return printsUsage(argv) ? run(argv, projectDir) : dispatchForSession(projectDir, argv, (given) => run(argv, projectDir, given), deps, options);
}
