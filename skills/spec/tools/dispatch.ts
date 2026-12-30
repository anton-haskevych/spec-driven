import { documentNotice } from "./publish/doc-queue";
import { projectHere } from "./workspaces/clone-hub";
import { gitAt } from "./core/git";
import { askOriginOnce } from "./core/ask-origin-once";
import { systemPhaseDeps } from "./commands/phase/context";
import { afterChange } from "./core/command-change";
import { upkeepSoon } from "./plan/upkeep-soon";
import { withUpkeepNotice } from "./plan/upkeep-notice";
import { questionCommand, QUESTION_USAGE } from "./commands/question";
import { CARD_USAGE, cardCommand } from "./commands/card";
import { crewAction } from "./crew/crew-actions";
import { sentElsewhere, workerOfSession } from "./crew/assignment";
import type { Worker } from "./crew/rules/crews";
import type { CrewDeps } from "./crew/deps";
import { CONTINUING_MODES, contextPack, systemContextDeps } from "./commands/context";
import { parseContextRequest } from "./context/request";
import type { WorkflowEntry } from "./context/overview";
import { doctorCommand, DOCTOR_USAGE } from "./commands/doctor";
import { editsCommand, EDITS_USAGE } from "./commands/edits";
import { GATES_USAGE, gatesReport } from "./commands/gates";
import { JOIN_USAGE, joinCommand } from "./commands/join";
import { graphCommand } from "./commands/graph";
import { LAUNCH_USAGE, launchCommand, systemLaunchDeps } from "./commands/launch";
import { lessonsCommand } from "./commands/lessons";
import { BOARD_USAGE, boardCommand, systemBoardDeps } from "./commands/board";
import { CLAIM_USAGE, claimCommand, systemClaimDeps } from "./commands/claim";
import { CREW_USAGE, crewCommand } from "./commands/crew";
import { dispatchForSession, type Dispatched } from "./commands/crew/arriving-worker";
import type { CrewsAtHand } from "./commands/crew/open-crews";
import { executionDeps } from "./commands/crew/runtime";
import { keptForPerson, releaseLeftClaims } from "./commands/crew/release-left";
import { ownSessionId } from "./sessions/own";
import { hasCloseEvidence, FINISH_USAGE, finishCommand } from "./commands/finish";
import { FOCUS_USAGE, focusCommand } from "./commands/focus";
import { LIST_USAGE, listCommand } from "./commands/list";
import { localProgressOr } from "./commands/local-progress";
import { OWNER_USAGE, ownerCommand } from "./commands/owner";
import { PAGE_USAGE, pageCommand } from "./commands/page";
import { PHASE_USAGE, phaseCommand } from "./commands/phase";
import { playbooksReport } from "./commands/playbooks";
import { PR_USAGE, prCommand } from "./commands/pr";
import { PUBLISH_DOCS_USAGE, publishDocsReport } from "./commands/publish-docs";
import { publishedOr } from "./commands/published-status";
import { PUSH_USAGE, pushCommand } from "./commands/push";
import { MERGE_BACK_USAGE, mergeBackReport } from "./commands/merge-back";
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
import { onlyLooks } from "./runtime/write-guard";
import { runsFromSource } from "./core/from-source";
import { findSpecs } from "./core/spec-folders";
import { bringUpToDate } from "./sync/bring-up-to-date";

export interface Command {
  usage: string;
  // It shows the board or decides by it. Then the hub is brought up to date first, once.
  board?: (args: readonly string[]) => boolean;
  run(projectDir: string, args: readonly string[], given: CommandDeps): string | Promise<string>;
}

// `assignment` is what the crew sent this session here for. Only its first commands have it.
export interface CommandDeps extends CrewsAtHand, Dispatched, WorkflowEntry {
  // The request it works on said that a person reviews the PR first.
  hold?: boolean;
}

const always = () => true;

const sentElsewhereLine = ({ spec, target, state }: Worker) => state === "ended"
  ? `Stop: this session worked for a crew on ${spec} ${target}, and that launch is over. Change nothing and hand off.`
  : `Stop: a crew sent this session for ${spec} ${target}. Ask for exactly that: execute ${spec} ${target}.`;

export const COMMANDS: Record<string, Command> = {
  doctor: { usage: DOCTOR_USAGE, run: (dir, args, { deps }) => doctorCommand(dir, args, deps?.runner) },
  context: {
    board: always,
    usage: "context <sub-command> <spec-name> [hint]",
    async run(dir, args, given) {
      const { assignment } = given, request = parseContextRequest(args, (name) => name === assignment?.spec || findSpecs(dir, name).length > 0);
      const isPersons = !assignment && CONTINUING_MODES.has(request.mode);
      const own = ownSessionId(given.deps?.env ?? process.env);
      const sent = request.mode === "execute" && !assignment && own ? sentElsewhere(given.crews?.store.read().workers ?? [], own, request) : undefined;
      const sentWithHold = request.mode === "babysit" && own !== undefined && given.crews && workerOfSession(given.crews.store.read().workers, given.crews.project, own)?.launch?.hold;
      if (isPersons) await releaseLeftClaims(dir, given);
      const pack = await contextPack(dir, request, { ...systemContextDeps(given.deps?.runner), onWorkflow: sent ? undefined : given.onWorkflow, ...(assignment && { worker: assignment }), ...(sentWithHold && { sentWithHold }) });
      const project = given.crews?.project ?? (given.deps && request.name && projectHere(gitAt(dir,given.deps.runner))?.project);
      const notices = project && request.name ? documentNotice(project,request.name) : [];
      const text = [...sent ? [sentElsewhereLine(sent)] : [], pack, ...pack && isPersons ? keptForPerson(dir,given) : [], ...notices].join("\n");
      return !assignment && pack.includes("</spec-pack>") ? withUpkeepNotice(text, dir, given.deps ?? executionDeps()) : text;
    },
  },
  lessons: { usage: "lessons …", run: lessonsCommand },
  graph: { usage: "graph …", run: (dir, args, { deps }) => graphCommand(dir, args, deps?.runner) },
  ready: { board: always, usage: READY_USAGE, run: (dir, args, { deps }) => readyCommand(dir, args, deps) },
  gates: { usage: GATES_USAGE, run: gatesReport },
  list: { board: always, usage: LIST_USAGE, run: (dir, args, { deps }) => listCommand(dir, args, systemBoardDeps(deps?.runner)) },
  board: { board: always, usage: BOARD_USAGE, run: (dir, args, { deps }) => boardCommand(dir, args, systemBoardDeps(deps?.runner)) },
  playbooks: { usage: "playbooks <spec-name>", run: (dir, args) => playbooksReport(dir, args[0]) },
  phase: { board: always, usage: PHASE_USAGE, run: (dir, args, { deps }) => phaseCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  settings: { usage: "settings", run: (dir) => settingsReport(dir) },
  pr: { board: always, usage: PR_USAGE, run: (dir, args, given) => prCommand(dir, args, given) },
  push: { board: always, usage: PUSH_USAGE, run: (dir, args) => pushCommand(dir, args) },
  "publish-docs": {
    usage: PUBLISH_DOCS_USAGE,
    run: (dir, args, { deps }) => publishDocsReport(dir, args, deps?.runner, () => bringUpToDate(dir, deps), ownSessionId(deps?.env ?? process.env)),
  },
  "resolve-docs": { board: (args) => args.includes("--push"), usage: RESOLVE_DOCS_USAGE, run: (dir, args) => resolveDocsReport(dir, args) },
  "merge-back": { board: (args) => args.includes("--push"), usage: MERGE_BACK_USAGE, run: (dir, args) => mergeBackReport(dir, args) },
  "close-check": { usage: CLOSE_CHECK_USAGE, async run(dir, args, { deps }) {
    if (!hasCloseEvidence(dir, deps?.runner)) await bringUpToDate(dir, deps, { writes: false });
    return closeCheckReport(dir, args, deps?.runner, deps?.now(), deps?.env);
  } },
  claim: { board: always, usage: CLAIM_USAGE, run: (dir, args, given) => claimCommand(dir, args, { ...systemClaimDeps(dir, given), assigned: given.assignment }) },
  edits: { usage: EDITS_USAGE, run: (dir, args) => editsCommand(dir, args) },
  crew: { board: ([action]) => !crewAction(action)?.facts.needsNoBoard, usage: CREW_USAGE, run: (dir, args, given) => crewCommand(dir, args, (command) => run(command, dir, given, onlyLooks(command)), given) },
  focus: { board: always, usage: FOCUS_USAGE, run: (dir, args) => focusCommand(dir, args) },
  ship: { board: always, usage: SHIP_USAGE, run: (dir, args) => shipCommand(dir, args) },
  finish: { usage: FINISH_USAGE, run: (dir, args, given) => finishCommand(dir, args, given, given.deps) },
  session: {
    usage: SESSION_USAGE,
    async run(dir, args, given) {
      const said = await sessionCommand(dir, args);
      if (args[0] === "end") await given.ended?.();
      return said;
    },
  },
  owner: { board: always, usage: OWNER_USAGE, run: (dir, args) => ownerCommand(dir, args) },
  "spec-status": { board: always, usage: SPEC_STATUS_USAGE, run: (dir, args) => specStatusCommand(dir, args) },
  launch: { board: always, usage: LAUNCH_USAGE, run: (dir, args, given) => launchCommand(dir, args, systemLaunchDeps(dir, given)) },
  trees: { usage: TREES_USAGE, run: (dir, args, { assignment }) => treesCommand(dir, args, { ...systemPlaceDeps(), ...(assignment && { assigned: assignment.cwd }) }) },
  record: { usage: RECORD_USAGE, run: (dir, args) => recordCommand(dir, args) },
  join: { usage: JOIN_USAGE, run: (dir, args) => joinCommand(dir, args) },
  plan: { board: ([action]) => action !== "revise", usage: PLAN_USAGE, run: (dir, args, { deps }) => planCommand(dir, args, deps) },
  question: { board: always, usage: QUESTION_USAGE, run: (dir, args, { deps }) => questionCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  card: { board: always, usage: CARD_USAGE, run: (dir, args, { deps }) => cardCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  page: { board: (args) => args.includes("--json"), usage: PAGE_USAGE, run: (dir, args) => pageCommand(dir, args) },
};

export const USAGE = `usage: bun spec.ts ${Object.values(COMMANDS)
  .map((command) => command.usage)
  .join(" | ")}`;

export async function run(argv: readonly string[], projectDir: string, deps: CommandDeps = {}, observed = false): Promise<string> {
  const [name, ...args] = argv;
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return USAGE;
  if (asksHow(args)) return `usage: bun spec.ts ${command.usage}`;
  const looking = onlyLooks(argv);
  if (!observed && command.board?.(args) && !args.includes("--local")) await bringUpToDate(projectDir, deps.deps, looking ? { writes: false } : {});
  const act = async () => command.run(projectDir, args, deps);
  const { crews } = deps;
  if (looking || !crews || crews.notMoved || name === "context" || name === "session") return act();
  return afterChange(act, () => upkeepSoon(crews.hub, crews.project, projectDir, Date.now(), undefined, deps.deps?.runner));
}

const asksHow = (args: readonly string[]) => args.slice(0, 2).includes("--help");
export const printsUsage = ([name, ...args]: readonly string[]) => name === undefined || !Object.hasOwn(COMMANDS, name) || asksHow(args);

type Options = WorkflowEntry & Pick<CommandDeps, "hold"> & Parameters<typeof dispatchForSession>[4];

const OWN_HUB = "These tools run from a source checkout with a hub of their own, so what sessions here do is missing. In a real project they push nothing and remove no folder. The installed plugin has the real hub.";

// Beside the output, which may be parsed. Only a skill reads context, and it throws the rest away.
async function sayingWhichHub(argv: readonly string[], act: () => Promise<string>): Promise<string> {
  if (process.env.SPEC_HUB || !runsFromSource()) return act();
  if (argv[0] === "context") return [OWN_HUB, await act()].join("\n");
  console.error(OWN_HUB);
  return act();
}

// A command as a session types it, in either app.
export async function runForSession(argv: readonly string[], projectDir: string, givenDeps?: CrewDeps, { hold = false, onWorkflow, ...options }: Options = {}): Promise<string> {
  if (printsUsage(argv)) return run(argv, projectDir);
  const asked = givenDeps ?? executionDeps();
  // Every part of a command asks which project this is. It stays the same while the command runs.
  const deps = { ...asked, runner: askOriginOnce(asked.runner) };
  const ordinary = () => sayingWhichHub(argv, () => dispatchForSession(projectDir, argv, (given) => run(argv, projectDir, { ...given, hold, onWorkflow }), deps, options));
  return publishedOr(projectDir, argv, () => localProgressOr(projectDir, argv, ordinary, deps), deps);
}
