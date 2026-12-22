import { workerReaders } from "../../commands/crew/worker-readers";
import { recoverPassWriters, withPassWriters } from "../../workspaces/pass-writer";
import { pauseIdentity } from "../../crew/run-authority";
import { betweenWrites } from "../../workspaces/admission";
import { jobInventory } from "../claude/job-inventory";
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
import { controllerToken, parseRunFile } from "../../crew/run-state";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { ghClient } from "../../pr/gh";
import type { PrView } from "../../pr/checks/types";
import { parsePrNumber } from "../../pr/resolve";
import { localLogOnly } from "../../commands/pr/log";
import { fullCommit } from "../../core/commit";
import { run } from "../../dispatch";
import { loadWorkspaces, type Workspace } from "../../workspaces/list";
import { ownerOf } from "../../workspaces/owner";
import { crewId, withCrewHost } from "../crew-host";
import { sameSession } from "../identity";
import { dispatchLegacy } from "../legacy-writer";
import { codexIdentity, type CodexEntryDeps } from "./entry";
import { captureShutdown } from "./worker-shutdown";
import { recordShutdown, runIdentity } from "../../crew/background-admission";
import { nativeCrew } from "./native-crew";
import { localDaemon } from "./probe";
import { connectPickup } from "./pickup-native";
import { assignmentTurns } from "./ordinary-history";
import { assignedThread, handoffCaller, handoffOperation } from "./worker-handoff";
import { checkBabysitterUpdate, messageWorker } from "./worker-message";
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
  const control = request.controller && args[0] === "crew" && ["tick", "wait", "roster", "message"].includes(args[1] ?? "")
    ? runFileStore(cwd, deps.runner, spec) : undefined;
  const initial = control?.ok && control.value.read();
  const token = initial ? controllerToken(initial) : undefined;
  const connected = await connectCrew();
  if (!connected.ok) return connected;
  const rpc = connected.value;
  try {
    const workers = () => owned(repository);
    const turns = worker ? await assignmentTurns(rpc, worker) : [];
    const currentTurn = turns[0];
    const resumedPr = mode === "babysit" && turns.length > 1;
    if (worker && currentTurn && mode === "babysit") {
      if (resumedPr && (currentTurn.status !== "inProgress" || await assignedThread(rpc, worker) !== "active"))
        throw Error("Continue the original babysitter on its configured server");
      if (worker.reservation.revision !== request.revision) {
        if (!resumedPr) throw Error(invalid);
        await checkBabysitterUpdate(rpc, worker, currentTurn.id, root, request.revision);
      }
    }
    const desktopWorker = worker && handoff ? await handoffCaller(rpc, worker, turns) : undefined;
    const revision = worker?.reservation.revision ?? request.revision;
    const host = nativeCrew({ own, cwd, root, rpc, workers, revision, controller: request.controller, desktopWorker });
    if (control?.ok && token && args[1] !== "message") {
      host.recovery = handle => {
        const saved = control.value.read();
        if (!saved || controllerToken(saved) !== token || parseRunFile(saved).overseer !== crewId(own)) return false;
        const run = withCrewHost(host, () => runIdentity(control.value, saved, handle.reservation.machine));
        return run?.run === handle.reservation.run && run.generation === handle.reservation.generation
          && parseRunFile(saved).launched.filter(row => row.id === crewId(handle.session)).length === 1;
      };
    }
    host.inventory = (home, bound) => jobInventory(home, bound, deps.runner);
    if (worker && !desktopWorker && currentTurn?.status !== "inProgress") throw Error(invalid);
    const preview = args[0] === "ready" && args.includes("--order");
    if (worker && args[0] === "context" && args[1] === "execute" && !handoff) await host.refresh("checkout");
    else if (callerOnly(args)) await host.refresh("caller");
    else if (worker && !preview) await host.refresh("sessions");
    else if (args[0] === "crew" && args[1] === "roster") await host.refresh("roster");
    else if (args[0] === "crew" && (args[1] === "wait" || (args[1] === "message" && !args.includes("--resume")))) {
      host.waitScope = { spec };
      await host.refresh("wait");
    }
    else await host.refresh();
    if (worker && mode === "execute" && args[0] === "claim" && args[1] === "take") {
      const paths = trees.value.map(t => t.path);
      if (host.sessions.some(s => s.status === "busy" && s.sessionId !== crewId(own) && ownerOf(s.cwd, paths) === cwd))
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
    if (request.controller && args[0] === "crew" && args[1] === "roster") {
      const jobs = host.agents();
      return jobs.ok ? { ok: true as const, value: JSON.stringify(jobs.value) } : jobs;
    }
    if (request.controller && args[0] === "crew" && !["start", "overseer", "board"].includes(args[1] ?? "")) {
      const store = runFileStore(cwd, deps.runner, spec);
      const saved = store.ok && store.value.read();
      if (!saved || parseRunFile(saved).overseer !== crewId(own)) throw Error("Check the original overseer before continuing");
    }
    const pickup = () => {
      if (handoff && worker) {
        const bound = pickupFor(cwd, ["context", "execute", spec!, target!], systemCrewDeps(workerReaders), worker);
        if (!bound || !("overlap" in bound)) throw Error("Handoff assignment changed");
        return bound;
      }
      return worker && (pickupFor(cwd, args, systemCrewDeps(workerReaders), worker)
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
      if (worker && (handoff || resumedPr)) {
        if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, worker))) throw Error("Worker turn changed before dispatch");
        const ending = (args[0] === "session" && args[1] === "end") || (resumedPr && args[0] === "close-check");
        const current = ending ? canDispatch(repository, worker.reservation.target, cwd)
          : resumedPr ? ownsPrClaim(git, worker) : recoverableClaim(git, { state: "owned", handle: worker }, tree.head);
        if (!current) throw Error("Worker ownership changed or could not be verified");
      }
      const refused = changed();
      if (refused) throw Error(refused);
      if (request.controller && args[0] === "crew" && args[1] === "message")
        return messageWorker(rpc, cwd, spec, args.slice(2), host, root, systemCrewDeps(workerReaders), initial ? pauseIdentity(initial) : undefined);
      const result = await run(args, cwd, { assigned, worker: reservation });
      if (worker && currentTurn && args[0] === "session" && args[1] === "end") {
        const store = runFileStore(cwd, deps.runner, worker.reservation.run === "run.md" ? undefined : spec);
        const handle = worker;
        const shutdown = await betweenWrites(() => captureShutdown({ handle: { ...handle, turn: currentTurn.id }, signal: AbortSignal.timeout(10000),
          read: ({ method, ...params }) => rpc.request(method, params) }).catch(() => undefined));
        // Older and interrupted handoffs still have the full terminal turn to inspect.
        if (store.ok && shutdown) await recordShutdown(store.value, systemCrewDeps(workerReaders), worker, shutdown);
      }
      return result;
    }, { binding: pickup(), refusal: dir => closed(dir) ?? changed() });
    const value = await withCrewHost(host, () => {
      if (request.controller && args[0] === "crew") {
        const scope = spec ?? "run.md:board";
        if (args[1] === "message") return withPassWriters(repository, scope, dispatch);
        if (args[1] === "tick") recoverPassWriters(repository, scope);
      }
      return dispatch();
    });
    return { ok: true as const, value };
  } finally { rpc.close(); }
}
