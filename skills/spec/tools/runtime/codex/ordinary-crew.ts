import { existsSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { prClaimId } from "../../claims/pr-claim";
import { reachOf } from "../../commands/crew/arriving-worker";
import { withCrews } from "../../commands/crew/open-crews";
import { placesInHub } from "../../commands/crew/phase-places";
import { executionDeps } from "../../commands/crew/runtime";
import { localLogOnly } from "../../commands/pr/log";
import { fullCommit } from "../../core/commit";
import { gitAt, type Git } from "../../core/git";
import { systemAsyncRunner } from "../../core/run";
import { assignmentOf, startsOn } from "../../crew/assignment";
import type { CrewDeps } from "../../crew/deps";
import { babysitterPrefix, type Plugin } from "../../crew/message-text";
import { ownershipCheck } from "../../crew/ownership-check";
import type { ProjectCrews } from "../../crew/project-crews";
import { occupies, type Worker } from "../../crew/rules/crews";
import { isTheirs } from "../../crew/rules/entering";
import { knownWorker } from "../../crew/worker-ports";
import { run } from "../../dispatch";
import type { PrView } from "../../pr/checks/types";
import { ghClient } from "../../pr/gh";
import { parsePrNumber } from "../../pr/resolve";
import { loadWorkspaces, type Workspace } from "../../workspaces/list";
import { ownerOf } from "../../workspaces/owner";
import { withCaller } from "../caller-context";
import { crewId } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import { crewCaller } from "./caller-sessions";
import { crewRequest, invalid } from "./crew-request";
import { claimsOn, rowFor, saveShutdown, type Here, type Placed } from "./crew-row";
import { codexIdentity, type CodexEntryDeps } from "./entry";
import { matchesMessage } from "./interactive-message";
import type { OrdinaryRequest } from "./invocation";
import { assignmentTurns, threadTurns } from "./ordinary-history";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import type { ProbeRpc } from "./probe-rpc";
import { callerOnly } from "./verify-session";
import { assignedThread, firstInput, handoffCaller, handoffOperation } from "./worker-handoff";

export { crewRequest };

export function matchesWorkerPr(git: Git, tree: Pick<Workspace, "branch" | "head">, args: string[], pr: PrView) {
  if (pr.number !== parsePrNumber(args[2] ?? "") || pr.headRefName !== tree.branch) return false;
  if (pr.headRefOid === tree.head) return true;
  return args[1] === "log" && localLogOnly(args.slice(2)) && pr.state === "OPEN" && fullCommit(pr.headRefOid)
    && git.out(["--no-replace-objects", "merge-base", "--is-ancestor", pr.headRefOid, tree.head]).ok;
}

export async function checkBabysitterUpdate(rpc: ProbeRpc, { spec, target, launch }: Pick<Worker, "spec" | "target" | "launch">, thread: string, turn: string, plugin: Plugin) {
  const first = await firstInput(rpc, thread, turn);
  const text = Array.isArray(first.content) && first.content[0]?.text;
  if (first.type !== "userMessage" || typeof text !== "string"
    || !text.split("\n").includes(babysitterPrefix({ spec, target, hold: !!launch?.hold }, plugin))
    || !matchesMessage(first.content, [{ type: "text", text }, { type: "skill", name: "spec", path: join(plugin.root, "skills/spec/SKILL.md") }]))
    throw Error("Use the package selected by the overseer for this babysitter continuation");
}

async function openCrewConnection() {
  const daemon = await localDaemon(systemAsyncRunner);
  return daemon.ok ? connectPickup(daemon.value.socketPath) : daemon;
}

export async function connectCrew() {
  const first = await openCrewConnection();
  if (first.ok) return first;
  await Bun.sleep(200);
  const second = await openCrewConnection();
  if (second.ok) return second;
  return { ok: false as const, reason: "Codex connection unavailable after retry · " + second.reason
    + (first.reason === second.reason ? "" : " (first attempt: " + first.reason + ")") };
}

export async function ordinaryCrew(input: OrdinaryRequest, cwd: string, deps: CodexEntryDeps) {
  const handoff = input.mode === "handoff";
  if (handoff && (input.words.length !== 2 || (input.alias && input.alias !== "handoff"))) throw Error(invalid);
  const request = crewRequest(handoff ? { ...input, mode: "execute", alias: undefined } : input);
  const identity = codexIdentity(request.revision, deps);
  if (!identity.ok) return identity;
  const own = identity.value;
  if (!existsSync(join(cwd, ".git"))) throw Error("Crew requires a Git checkout root");
  const git = gitAt(cwd, deps.runner);
  const trees = loadWorkspaces(git);
  const tree = trees.ok && trees.value.find(t => t.path === cwd);
  if (!tree || tree.isMain !== request.controller || realpathSync.native(cwd) !== cwd)
    throw Error("Start the overseer in the main checkout and workers in their assigned worktrees");
  const { args, spec, target } = request;
  if (handoff && (!spec || !target || !handoffOperation(args, spec, target))) throw Error("Outside the assigned handoff");
  const crewDeps: CrewDeps = { ...executionDeps(), runner: deps.runner, env: deps.env };
  const here = { own, cwd, git, tree, paths: trees.value.map(({ path }) => path) };
  // The move has to know who asks.
  return withCaller({ own, revision: request.revision, sessions: [], crew: true }, () =>
    withCrews(cwd, crewDeps, reachOf(args), (crews) => inCrew({ request, handoff, here, crews, crewDeps, root: deps.assets.root })));
}

interface InCrew {
  request: ReturnType<typeof crewRequest>;
  handoff: boolean;
  here: Here & { tree: Workspace; paths: string[] };
  crews: ProjectCrews;
  crewDeps: CrewDeps;
  root: string;
}

async function inCrew({ request, handoff, here, crews, crewDeps, root }: InCrew) {
  const { own, cwd, git, tree } = here;
  const { args, spec, mode, controller } = request;
  const { runner } = crewDeps;
  const { store, project } = crews;
  const me = crewId(own);
  const workersHere = () => store.read().workers.filter((worker) => worker.project === project);
  const row = controller ? undefined : rowFor(request, workersHere(), here, handoff);
  if (!controller && !row) throw Error(crews.notMoved?.why ?? invalid);
  if (row && mode === "execute" && ["gates", "settings", "playbooks"].includes(args[0] ?? ""))
    return { ok: true as const, value: await run(args, cwd) };
  const connected = await connectCrew();
  if (!connected.ok) return connected;
  const rpc = connected.value;
  try {
    // A start whose answer got lost doesn't know its turn yet.
    const firstTurn = row && (row.turn ?? (await threadTurns(rpc, own.id)).at(-1)?.id);
    const worker: Placed | undefined = row && { ...row, session: me, ...(firstTurn !== undefined && { turn: firstTurn }) };
    const known = worker && knownWorker(worker);
    const turns = known && await assignmentTurns(rpc, known);
    const currentTurn = turns?.[0];
    if (known && (row?.state !== "started" || row.turn === undefined)) await assignedThread(rpc, known);
    const resumedPr = mode === "babysit" && !!turns && turns.length > 1;
    if (worker && known && currentTurn && mode === "babysit") {
      if (resumedPr && (currentTurn.status !== "inProgress" || (await assignedThread(rpc, known)).status !== "active"))
        throw Error("Continue the original babysitter on its configured server");
      if (worker.launch?.revision !== request.revision) {
        if (!resumedPr) throw Error(invalid);
        await checkBabysitterUpdate(rpc, worker, own.id, currentTurn.id, { root, revision: request.revision });
      }
    }
    const desktopWorker = known && turns && handoff ? await handoffCaller(rpc, known, turns) : undefined;
    const caller = crewCaller({ own, cwd, rpc, revision: worker?.launch?.revision ?? request.revision, controller, desktopWorker });
    if (worker && !desktopWorker && currentTurn?.status !== "inProgress") throw Error(invalid);
    const preview = args[0] === "ready" && args.includes("--order");
    if (worker && args[0] === "context" && args[1] === "execute" && !handoff) await caller.refresh("checkout");
    else if (callerOnly(args)) await caller.refresh("caller");
    else if (worker && !preview) await caller.refresh("sessions");
    else if (args[0] === "crew" && (args[1] === "wait" || (args[1] === "message" && !args.includes("--resume")))) {
      caller.waitScope = { spec };
      await caller.refresh("caller");
    }
    else await caller.refresh();
    if (worker && mode === "execute" && args[0] === "claim" && args[1] === "take"
      && caller.sessions.some(s => s.status === "busy" && s.sessionId !== me && ownerOf(s.cwd, here.paths) === cwd))
      throw Error("Another active Codex session is using the assigned checkout. Preserve the assignment.");
    if (!controller && args[0] === "pr" && args[2]) {
      const number = parsePrNumber(args[2]);
      if (number !== undefined) {
        const pr = ghClient(cwd, runner).prView(number);
        if (!pr.ok || !matchesWorkerPr(git, tree, args, pr.value))
          throw Error("PR does not match the assigned branch and commit");
      }
    }
    const isStart = startsOn(args) !== undefined;
    const enter = async () => {
      if (!worker || !(isStart || row?.state === "uncertain")) return;
      const entered = await placesInHub(crews, cwd, crewDeps).enter({ spec: worker.spec, phase: mode === "babysit" ? prClaimId(worker.target) : worker.target, session: me, cwd, turn: firstTurn });
      if (!entered.ok) throw Error(entered.reason);
    };
    const changed = () => {
      if (!worker) return;
      const fresh = loadWorkspaces(git);
      const current = fresh.ok && fresh.value.find(t => t.path === cwd);
      const now = store.read().workers.find(({ id }) => id === worker.id);
      return !current || current.branch !== tree.branch || current.head !== tree.head
        || !now || !occupies(now) || !isTheirs(now, { session: me, host: "codex", cwd }) ? invalid : undefined;
    };
    const ending = (args[0] === "session" && args[1] === "end") || (resumedPr && args[0] === "close-check");
    const closed = ownershipCheck(cwd, args, own, { runner, workers: () => ({ ok: true, value: workersHere() }) });
    const dispatch = () => dispatchLegacy(cwd, args, runner, async () => {
      if (worker && known && (handoff || resumedPr)) {
        if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, known))) throw Error("Worker turn changed before dispatch");
        const claims = claimsOn(crews, worker);
        if (!(ending ? claims.isFree : claims.isHeld)) throw Error("Worker ownership changed or could not be verified");
      }
      const refused = changed();
      if (refused) throw Error(refused);
      await enter();
      const assignment = worker && mode === "execute" && isStart ? assignmentOf(store.read(), worker) : undefined;
      const result = await run(args, cwd, { crews, deps: crewDeps, ...(assignment && { assignment }) });
      if (worker && currentTurn && args[0] === "session" && args[1] === "end") await saveShutdown(crews, own, worker, currentTurn, rpc);
      return result;
    }, { refusal: dir => closed(dir) ?? changed() });
    return { ok: true as const, value: await withCaller(caller, dispatch) };
  } finally { rpc.close(); }
}
