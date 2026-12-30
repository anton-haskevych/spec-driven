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
import { beforeCommand, bringUpToDate } from "./sync/bring-up-to-date";
import type { BoardNeed } from "./core/board-need";

export interface Command {
  usage: string;
  needs: BoardNeed | ((args: readonly string[], given: CommandDeps) => BoardNeed);
  run(projectDir: string, args: readonly string[], given: CommandDeps): string | Promise<string>;
}

// `assignment` is what the crew sent this session here for. Only its first commands have it.
export interface CommandDeps extends CrewsAtHand, Dispatched, WorkflowEntry {
  // The request it works on said that a person reviews the PR first.
  hold?: boolean;
}

const pushes = (args: readonly string[]): BoardNeed => args.includes("--push") ? "fresh" : "none";

const sentElsewhereLine = ({ spec, target, state }: Worker) => state === "ended"
  ? `Stop: this session worked for a crew on ${spec} ${target}, and that launch is over. Change nothing and hand off.`
  : `Stop: a crew sent this session for ${spec} ${target}. Ask for exactly that: execute ${spec} ${target}.`;

export const COMMANDS: Record<string, Command> = {
  doctor: { needs: "none", usage: DOCTOR_USAGE, run: (dir, args, { deps }) => doctorCommand(dir, args, deps?.runner) },
  context: {
    // A worker's pack says whether it may start. Everybody else asks again when they claim.
    needs: (_, { assignment }) => assignment ? "fresh" : "hub",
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
  lessons: { needs: "none", usage: "lessons …", run: lessonsCommand },
  graph: { needs: "none", usage: "graph …", run: (dir, args, { deps }) => graphCommand(dir, args, deps?.runner) },
  ready: { needs: "hub", usage: READY_USAGE, run: (dir, args, { deps }) => readyCommand(dir, args, deps) },
  gates: { needs: "none", usage: GATES_USAGE, run: gatesReport },
  list: { needs: "hub", usage: LIST_USAGE, run: (dir, args, { deps }) => listCommand(dir, args, systemBoardDeps(deps?.runner)) },
  board: { needs: "hub", usage: BOARD_USAGE, run: (dir, args, { deps }) => boardCommand(dir, args, systemBoardDeps(deps?.runner)) },
  playbooks: { needs: "none", usage: "playbooks <spec-name>", run: (dir, args) => playbooksReport(dir, args[0]) },
  phase: { needs: "hub", usage: PHASE_USAGE, run: (dir, args, { deps }) => phaseCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  settings: { needs: "none", usage: "settings", run: (dir) => settingsReport(dir) },
  pr: { needs: ([action = ""]) => ["open", "merge", "hold"].includes(action) ? "fresh" : "hub", usage: PR_USAGE, run: (dir, args, given) => prCommand(dir, args, given) },
  push: { needs: "fresh", usage: PUSH_USAGE, run: (dir, args) => pushCommand(dir, args) },
  "publish-docs": {
    needs: "none",
    usage: PUBLISH_DOCS_USAGE,
    run: (dir, args, { deps }) => publishDocsReport(dir, args, deps?.runner, () => bringUpToDate(dir, deps), ownSessionId(deps?.env ?? process.env)),
  },
  "resolve-docs": { needs: pushes, usage: RESOLVE_DOCS_USAGE, run: (dir, args) => resolveDocsReport(dir, args) },
  "merge-back": { needs: pushes, usage: MERGE_BACK_USAGE, run: (dir, args) => mergeBackReport(dir, args) },
  "close-check": { needs: "none", usage: CLOSE_CHECK_USAGE, async run(dir, args, { deps }) {
    if (!hasCloseEvidence(dir, deps?.runner)) await bringUpToDate(dir, deps, { writes: false });
    return closeCheckReport(dir, args, deps?.runner, deps?.now(), deps?.env);
  } },
  claim: { needs: ([action = ""]) => ["take", "release"].includes(action) ? "fresh" : "hub", usage: CLAIM_USAGE, run: (dir, args, given) => claimCommand(dir, args, { ...systemClaimDeps(dir, given), assigned: given.assignment }) },
  edits: { needs: "none", usage: EDITS_USAGE, run: (dir, args) => editsCommand(dir, args) },
  crew: { needs: ([action]) => crewAction(action)?.facts.needs ?? "none", usage: CREW_USAGE, run: (dir, args, given) => crewCommand(dir, args, (command) => run(command, dir, given), given) },
  focus: { needs: "hub", usage: FOCUS_USAGE, run: (dir, args) => focusCommand(dir, args) },
  ship: { needs: "hub", usage: SHIP_USAGE, run: (dir, args) => shipCommand(dir, args) },
  finish: { needs: "none", usage: FINISH_USAGE, run: (dir, args, given) => finishCommand(dir, args, given, given.deps) },
  session: {
    needs: ([action]) => action === "register" ? "hub" : "none",
    usage: SESSION_USAGE,
    async run(dir, args, given) {
      const said = await sessionCommand(dir, args, { ...systemPhaseDeps(given.deps?.runner), ...(given.deps && { env: given.deps.env, now: given.deps.now }) });
      if (args[0] === "end") await given.ended?.();
      return said;
    },
  },
  owner: { needs: "hub", usage: OWNER_USAGE, run: (dir, args) => ownerCommand(dir, args) },
  "spec-status": { needs: "hub", usage: SPEC_STATUS_USAGE, run: (dir, args) => specStatusCommand(dir, args) },
  launch: { needs: "fresh", usage: LAUNCH_USAGE, run: (dir, args, given) => launchCommand(dir, args, systemLaunchDeps(dir, given)) },
  trees: { needs: "none", usage: TREES_USAGE, run: (dir, args, { assignment }) => treesCommand(dir, args, { ...systemPlaceDeps(), ...(assignment && { assigned: assignment.cwd }) }) },
  // Taking a plan off the board, or its text off main, goes by what origin says now.
  record: { needs: (args) => args.includes("--unjoin") ? "fresh" : args[0] === "export" ? "hub" : "none", usage: RECORD_USAGE, run: (dir, args) => recordCommand(dir, args) },
  join: { needs: (args) => args.includes("--tidy") ? "fresh" : "hub", usage: JOIN_USAGE, run: (dir, args) => joinCommand(dir, args) },
  plan: { needs: "hub", usage: PLAN_USAGE, run: (dir, args, { deps }) => planCommand(dir, args, deps) },
  question: { needs: "hub", usage: QUESTION_USAGE, run: (dir, args, { deps }) => questionCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  card: { needs: "hub", usage: CARD_USAGE, run: (dir, args, { deps }) => cardCommand(dir, args, systemPhaseDeps(deps?.runner)) },
  page: { needs: (args) => args.includes("--json") ? "hub" : "none", usage: PAGE_USAGE, run: (dir, args) => pageCommand(dir, args) },
};

export const USAGE = `usage: bun spec.ts ${Object.values(COMMANDS)
  .map((command) => command.usage)
  .join(" | ")}`;

export async function run(argv: readonly string[], projectDir: string, deps: CommandDeps = {}): Promise<string> {
  const [name, ...args] = argv;
  const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) return USAGE;
  if (asksHow(args)) return `usage: bun spec.ts ${command.usage}`;
  const looking = onlyLooks(argv);
  const need = args.includes("--local") ? "none" : typeof command.needs === "function" ? command.needs(args, deps) : command.needs;
  const silence = await beforeCommand(projectDir, need, deps.deps, looking ? { writes: false } : {});
  const act = async () => beside(argv, silence, await command.run(projectDir, args, deps));
  const { crews } = deps;
  if (looking || !crews || crews.notMoved || name === "context" || name === "session") return act();
  return afterChange(act, () => upkeepSoon(crews.hub, crews.project, projectDir, Date.now(), undefined, deps.deps?.runner));
}

// Not in the output, which may be parsed. Only a skill reads context, and it throws the rest away.
function beside([name]: readonly string[], line: string | undefined, said: string): string {
  if (line === undefined) return said;
  if (name === "context") return [line, said].filter(Boolean).join("\n");
  console.error(line);
  return said;
}

const asksHow = (args: readonly string[]) => args.slice(0, 2).includes("--help");
export const printsUsage = ([name, ...args]: readonly string[]) => name === undefined || !Object.hasOwn(COMMANDS, name) || asksHow(args);

type Options = WorkflowEntry & Pick<CommandDeps, "hold"> & Parameters<typeof dispatchForSession>[4];

const OWN_HUB = "These tools run from a source checkout with a hub of their own, so what sessions here do is missing. In a real project they push nothing and remove no folder. The installed plugin has the real hub.";

const sayingWhichHub = async (argv: readonly string[], act: () => Promise<string>): Promise<string> =>
  beside(argv, process.env.SPEC_HUB || !runsFromSource() ? undefined : OWN_HUB, await act());

// A command as a session types it, in either app.
export async function runForSession(argv: readonly string[], projectDir: string, givenDeps?: CrewDeps, { hold = false, onWorkflow, ...options }: Options = {}): Promise<string> {
  if (printsUsage(argv)) return run(argv, projectDir);
  const asked = givenDeps ?? executionDeps();
  // Every part of a command asks which project this is. It stays the same while the command runs.
  const deps = { ...asked, runner: askOriginOnce(asked.runner) };
  const ordinary = () => sayingWhichHub(argv, () => dispatchForSession(projectDir, argv, (given) => run(argv, projectDir, { ...given, hold, onWorkflow }), deps, options));
  return publishedOr(projectDir, argv, () => localProgressOr(projectDir, argv, ordinary, deps), deps);
}
