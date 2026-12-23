import { workerHosts } from "../../commands/crew/worker-hosts";
import { pauseIdentity } from "../../crew/run-authority";
import { betweenWrites } from "../../workspaces/admission";
import { existsSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import type { OrdinaryRequest } from "./invocation";
import { gitAt, gitCommonDir, type Git } from "../../core/git";
import { systemAsyncRunner } from "../../core/run";
import { readReservations } from "../../crew/machine-participants";
import { ownershipCheck } from "../../crew/ownership-check";
import { pickupFor } from "../../crew/pickup";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { parseRunFile } from "../../crew/run-state";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { ghClient } from "../../pr/gh";
import type { PrView } from "../../pr/checks/types";
import { parsePrNumber } from "../../pr/resolve";
import { localLogOnly } from "../../commands/pr/log";
import { fullCommit } from "../../core/commit";
import { run } from "../../dispatch";
import { loadWorkspaces, type Workspace } from "../../workspaces/list";
import { ownerOf } from "../../workspaces/owner";
import { withCaller } from "../caller-context";
import { crewId, sameSession } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import { codexIdentity, type CodexEntryDeps } from "./entry";
import { captureShutdown } from "./worker-shutdown";
import { recordShutdown } from "../../crew/background-admission";
import { crewCaller } from "./caller-sessions";
import { localDaemon } from "./probe";
import type { ProbeRpc } from "./probe-rpc";
import { connectPickup } from "./pickup-native";
import { assignmentTurns } from "./ordinary-history";
import { assignedThread, firstInput, handoffCaller, handoffOperation } from "./worker-handoff";
import { crewMessage } from "../../commands/crew/message";
import { babysitterPrefix } from "../../crew/message-text";
import { knownWorker } from "../../crew/known-worker";
import { matchesMessage } from "./interactive-message";
import { callerOnly } from "./verify-session";
import { ownsPrClaim, recoverableClaim } from "../../crew/claim-recovery";
import { canDispatch } from "../../crew/ordinary-capacity";

import { crewRequest, invalid } from "./crew-request";
export { crewRequest };

export function matchesWorkerPr(git: Git, tree: Pick<Workspace, "branch" | "head">, args: string[], pr: PrView) {
  if (pr.number !== parsePrNumber(args[2] ?? "") || pr.headRefName !== tree.branch) return false;
  if (pr.headRefOid === tree.head) return true;
  return args[1] === "log" && localLogOnly(args.slice(2)) && pr.state === "OPEN" && fullCommit(pr.headRefOid)
    && git.out(["--no-replace-objects", "merge-base", "--is-ancestor", pr.headRefOid, tree.head]).ok;
}

function owned(common: string): WorkerHandle[] {
  const record = readReservations(common);
  if (!record) throw Error("Crew state unreadable. Preserve assignments.");
  return record.flatMap(row => row.state === "owned" && row.handle.reservation.checkout !== undefined ? [row.handle] : []);
}

export async function checkBabysitterUpdate(rpc: ProbeRpc, { session, reservation }: WorkerHandle, turn: string, plugin: { root: string; revision: string }) {
  const first = await firstInput(rpc, session.id, turn);
  const text = Array.isArray(first.content) && first.content[0]?.text;
  if (first.type !== "userMessage" || typeof text !== "string"
    || !text.split("\n").includes(babysitterPrefix({ spec: reservation.target.spec, target: reservation.target.id, hold: !!reservation.checkout?.hold }, plugin))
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
  const { root } = deps.assets;
  const handoff = input.mode === "handoff";
  if (handoff && (input.words.length !== 2 || (input.alias && input.alias !== "handoff"))) throw Error(invalid);
  const request = crewRequest(handoff ? { ...input, mode: "execute", alias: undefined } : input);
  const identity = codexIdentity(request.revision, deps);
  if (!identity.ok) return identity;
  const own = identity.value;
  if (!existsSync(join(cwd, ".git"))) throw Error("Crew requires a Git checkout root");
  const git = gitAt(cwd, deps.runner);
  const dir = gitCommonDir(git);
  const trees = loadWorkspaces(git);
  const tree = trees.ok && trees.value.find(t => t.path === cwd);
  if (!dir.ok || !tree || tree.isMain !== request.controller || realpathSync.native(cwd) !== cwd)
    throw Error("Start the overseer in the main checkout and workers in their assigned worktrees");
  const repository = realpathSync.native(dir.value);
  const { args, spec, target, mode } = request;
  if (handoff && (!spec || !target || !handoffOperation(args, spec, target))) throw Error("Outside the assigned handoff");
  let worker: WorkerHandle | undefined;
  if (!request.controller) {
    // The first worker command may race the controller's durable receipt.
    const find = () => owned(repository).find(w => sameSession(w.session, own));
    const deadline = Date.now() + 10000;
    while (!find() && Date.now() < deadline) await Bun.sleep(100);
    worker = find();
    const bound = worker?.reservation;
    const saved = bound?.checkout;
    if (!worker || !bound || !saved || saved.branch !== tree.branch || saved.hold !== request.hold
      || (!handoff && mode !== "babysit" && bound.revision !== request.revision)
      || (saved.head !== tree.head && !git.out(["merge-base", "--is-ancestor", saved.head, tree.head]).ok)
      || bound.cwd !== cwd || bound.target.kind !== mode || bound.target.spec !== spec
      || bound.target.id !== target) throw Error(invalid);
    if (mode === "execute" && ["gates", "settings", "playbooks"].includes(args[0] ?? ""))
      return { ok: true as const, value: await run(args, cwd) };
  }
  const told = request.controller && args[0] === "crew" && args[1] === "message" ? runFileStore(cwd, deps.runner, spec) : undefined;
  const initial = told?.ok && told.value.read();
  const connected = await connectCrew();
  if (!connected.ok) return connected;
  const rpc = connected.value;
  try {
    const known = worker && knownWorker(worker);
    const turns = known && await assignmentTurns(rpc, known);
    const currentTurn = turns?.[0];
    const resumedPr = mode === "babysit" && !!turns && turns.length > 1;
    if (worker && known && currentTurn && mode === "babysit") {
      if (resumedPr && (currentTurn.status !== "inProgress" || (await assignedThread(rpc, known)).status !== "active"))
        throw Error("Continue the original babysitter on its configured server");
      if (worker.reservation.revision !== request.revision) {
        if (!resumedPr) throw Error(invalid);
        await checkBabysitterUpdate(rpc, worker, currentTurn.id, { root, revision: request.revision });
      }
    }
    const desktopWorker = known && turns && handoff ? await handoffCaller(rpc, known, turns) : undefined;
    const revision = worker?.reservation.revision ?? request.revision;
    const caller = crewCaller({ own, cwd, rpc, revision, controller: request.controller, desktopWorker });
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
    if (worker && mode === "execute" && args[0] === "claim" && args[1] === "take") {
      const paths = trees.value.map(t => t.path);
      if (caller.sessions.some(s => s.status === "busy" && s.sessionId !== crewId(own) && ownerOf(s.cwd, paths) === cwd))
        throw Error("Another active Codex session is using the assigned checkout. Preserve the assignment.");
    }
    if (!request.controller && args[0] === "pr" && args[2]) {
      const number = parsePrNumber(args[2]);
      if (number !== undefined) {
        const pr = ghClient(cwd, deps.runner).prView(number);
        if (!pr.ok || !matchesWorkerPr(git, tree, args, pr.value))
          throw Error("PR does not match the assigned branch and commit");
      }
    }
    if (request.controller && args[0] === "crew" && !["start", "overseer", "board"].includes(args[1] ?? "")
      && !(args[1] === "direct" && args[4] === "--before-start")) {
      const store = runFileStore(cwd, deps.runner, spec);
      const saved = store.ok && store.value.read();
      if (!saved || parseRunFile(saved).overseer !== crewId(own)) throw Error("Check the original overseer before continuing");
    }
    const pickup = () => {
      if (handoff && worker) {
        const bound = pickupFor(cwd, ["context", "execute", spec!, target!], systemCrewDeps(workerHosts), worker);
        if (!bound || !("overlap" in bound)) throw Error("Handoff assignment changed");
        return bound;
      }
      return worker && (pickupFor(cwd, args, systemCrewDeps(workerHosts), worker)
        ?? (worker.reservation.target.kind === "execute" ? { effect: worker.reservation } : undefined));
    };
    const changed = () => {
      if (!worker) return;
      const fresh = loadWorkspaces(git);
      const current = fresh.ok && fresh.value.find(t => t.path === cwd);
      return !current || current.branch !== tree.branch || current.head !== tree.head
        || !isDeepStrictEqual(owned(repository).find(w => sameSession(w.session, own)), worker) ? invalid : undefined;
    };
    const closed = ownershipCheck(cwd, args, own, { runner: deps.runner });
    const dispatch = () => dispatchLegacy(cwd, args, deps.runner, async (assigned, reservation) => {
      if (worker && known && (handoff || resumedPr)) {
        if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, known))) throw Error("Worker turn changed before dispatch");
        const ending = (args[0] === "session" && args[1] === "end") || (resumedPr && args[0] === "close-check");
        const current = ending ? canDispatch(repository, worker.reservation.target, cwd)
          : resumedPr ? ownsPrClaim(git, worker) : recoverableClaim(git, { state: "owned", handle: worker }, tree.head);
        if (!current) throw Error("Worker ownership changed or could not be verified");
      }
      const refused = changed();
      if (refused) throw Error(refused);
      if (told) return crewMessage(told, args.slice(2), systemCrewDeps(workerHosts), { root, revision: caller.revision }, initial ? pauseIdentity(initial) : undefined);
      const result = await run(args, cwd, { assigned, worker: reservation });
      if (worker && currentTurn && args[0] === "session" && args[1] === "end") {
        const store = runFileStore(cwd, deps.runner, worker.reservation.run === "run.md" ? undefined : spec);
        const handle = worker;
        const shutdown = await betweenWrites(() => captureShutdown({ worker: { id: handle.session.id, cwd, turn: currentTurn.id, launchKey: handle.reservation.launchKey }, signal: AbortSignal.timeout(10000),
          read: ({ method, ...params }) => rpc.request(method, params) }).catch(() => undefined));
        // Older and interrupted handoffs still have the full terminal turn to inspect.
        if (store.ok && shutdown) await recordShutdown(store.value, systemCrewDeps(workerHosts), worker, shutdown);
      }
      return result;
    }, { binding: pickup(), refusal: dir => closed(dir) ?? changed() });
    const value = await withCaller(caller, dispatch);
    return { ok: true as const, value };
  } finally { rpc.close(); }
}
