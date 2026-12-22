import { workerTitle } from "./reservations-document";
import { recheckOffers } from "./slot-recheck";
import { markUnsent } from "./launch-withdrawal";
import { observedMessage } from "./worker-followup";
import { gitAt } from "../core/git";
import { releaseStoppedClaim } from "./claim-recovery";
import type { Publication } from "./close-out";
import { reserveOrdinary } from "./ordinary-recovery";
import { canDispatch } from "./ordinary-capacity";
import { localEnrollment } from "./background-enrollment";
import { crewHost, crewId } from "../runtime/crew-host";
import { lstatSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import type { Result } from "../core/result";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseFrontmatter, stringField } from "../core/frontmatter";
import { isoTimestamp } from "../core/schedule";
import { launchTitle } from "../launch/title";
import { endedJob, type Agent } from "../sessions/agents";
import { legacyClaudeRef, ownSessionId } from "../sessions/own";
import { backgroundCapacity, rosterObservation } from "./background-capacity";
import type { CrewDeps, RunFileStore } from "./deps";
import { machineDirectory, machineIndex, prepareMachine, unavailable } from "./machine-index";
import { betweenWrites } from "../workspaces/admission";
import { recordedLaunch } from "./launch-receipt";
import { EditInProgress } from "../workspaces/edit-marker";
import { participant, readReservations } from "./machine-participants";
import { reserveOnMachine } from "./managed-run-capacity";
import { CHANGED, transaction, type Removal } from "./reservation-transaction";
import { buildLaunchReleased } from "./build-launch-released";
import { sameWorker, type WorkerHandle } from "./worker-ownership";
import { recordNativeRoot, recordNativeJob, removeWorker, updateBackground, type ReservationContext, type ReservationRequest } from "./reservations";
import { parseRunFile, type LaunchedEntry } from "./run-state";
import { workerAuthority, type WorkerRun } from "./worker-authority";
import type { StartingWorker } from "./worker-ownership";

const refuse = (reason: string) => ({ ok: false, reason } as const);
const released = { ok: true, value: true } as const;
const undelivered = "its published work changed while it was being closed";
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function runIdentity(store: RunFileStore, text: string, machine: string): WorkerRun | undefined {
  const { runner, spec, overseer } = parseRunFile(text);
  const parsed = parseFrontmatter(text);
  const started = parsed.kind === "ok" && stringField(parsed.data, "started");
  if (!runner || !overseer || !started) return;
  const repository = realpathSync.native(dirname(dirname(dirname(store.path))));
  return { repository, run: basename(store.path), runner, spec: spec ?? null,
    // A verified takeover changes the controller, not the run's outstanding jobs.
    generation: hash([started, runner, spec, crewHost()?.own.source ?? (parsed.kind === "ok" && stringField(parsed.data, "generation-owner") || overseer), machine]),
    owner: { machine, user: runner, session: crewHost()?.own ?? legacyClaudeRef(overseer) } };
}

export function reservationContext(store: RunFileStore, deps: CrewDeps, current: WorkerRun, text: string): ReservationContext {
  const { caps } = parseRunFile(text);
  const { repository, run, generation } = current;
  const { projectDir, path } = store;
  return { background: true, ordinary: deps.machine?.automatic && !deps.machine.observe, repository, run, generation, projectDir: projectDir ?? dirname(repository), runner: deps.runner,
    controlCurrent: () => store.read() === text && realpathSync.native(path) === join(repository, "spec-board", "crew", run),
    refresh: async verify => {
      const held = verify();
      if (!held.ok) return held;
      return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: caps, otherMachineWorkers: 0 } };
    } };
}

export async function admitBackground(store: RunFileStore, deps: CrewDeps, text: string, target: ReservationRequest["target"]) {
  const current = runIdentity(store, text, deps.machine?.host ?? hostname());
  const own = ownSessionId(deps.env);
  if (!current || (deps.pass ? !deps.pass.authorized(text) : (deps.machine?.automatic && !own) || (crewHost() && parseRunFile(text).overseer !== own) || (own && own !== crewId(current.owner.session))) || parseRunFile(text).state !== "running") return unavailable;
  const { repository, owner } = current;
  const directory = deps.machine?.directory(repository) ?? machineDirectory();
  const enrollment = deps.machine?.automatic ? localEnrollment(directory, current, deps) : deps.machine?.enrollment;
  const index = prepareMachine(directory, repository, deps.runner, enrollment);
  if (!index || !index.repositories.includes(repository)) return { ok: false, reason: enrollment?.problem ?? unavailable.reason } as const;
  const ctx = reservationContext(store, deps, current, text);
  const request: ReservationRequest = {
    target, ...(deps.machine?.automatic && { dispatchedAt: isoTimestamp(deps.now()) }), machine: owner.machine, user: owner.user, source: owner.session.source, cwd: repository,
    revision: crewHost()?.revision ?? "sha256:" + hash([current.generation, target, text]),
  };
  const refresh = workerAuthority(current, async (sample, verify) => {
    const live = machineIndex(directory);
    if (!live || live.epoch !== index.epoch || !verify().ok || store.read() !== text) return unavailable;
    if (!deps.machine?.observe && !deps.machine?.automatic && (live.configured.length !== 1 || !isDeepStrictEqual(live.configured[0], owner.session.source))) return unavailable;
    const observed = deps.machine?.observe
      ? await deps.machine.observe(live, sample) : rosterObservation(live, sample, crewHost()?.agents() ?? deps.agents(), deps.runner, owner.session.source);
    if (!observed.ok) return observed;
    if (observed.value.inventory.sample !== sample || live.revision !== machineIndex(directory)?.revision) return unavailable;
    const capacity = backgroundCapacity(live, current, observed.value, deps.machine?.automatic);
    if (!capacity.ok) return capacity;
    return { ok: true, value: { sample, current, caller: owner, state: "running", caps: parseRunFile(text).caps,
      coverage: "complete", selection: { request, specOwner: null }, ...capacity.value } };
  });
  const saved = ctx.ordinary
    ? await reserveOrdinary(index, ctx, request, deps, parseRunFile(text).caps)
    : await reserveOnMachine(directory, { ...ctx, refresh }, request);
  if (!saved.ok) return saved;
  // A late response belongs to this exact row even after controller transfer.
  // Sending still requires the original controller at the host boundary.
  return { ok: true, value: backgroundAttempt(attemptContext(ctx, store, owner.machine), saved.value, deps) } as const;
}

function attemptContext(ctx: ReservationContext, store: RunFileStore, machine: string): ReservationContext {
  return { ...ctx, controlCurrent() {
    const text = store.read();
    return !!text && realpathSync.native(store.path) === join(ctx.repository, "spec-board", "crew", ctx.run)
      && runIdentity(store, text, machine)?.generation === ctx.generation;
  } };
}

function backgroundAttempt(ctx: ReservationContext, starting: StartingWorker, deps: CrewDeps) {
  let saved = starting;
  async function replace(next: StartingWorker) {
    const result = await updateBackground(ctx, saved, next);
    if (result.ok) saved = next;
    return result;
  }
  async function withdraw() {
    const result = await removeWorker(ctx, saved, { kind: "withdrawn" });
    if (result.ok && ctx.ordinary && deps.machine) recheckOffers(deps.machine.directory(ctx.repository), { deps });
    return result;
  }
  return {
    launchKey: saved.reservation.launchKey,
    unsent: () => markUnsent(saved),
    cancel: async () => saved.state === "starting" ? withdraw() : refuse("the worker may already have started"),
    async bind(cwd: string, checkout?: ReservationRequest["checkout"]) {
      if (!canDispatch(ctx.repository, saved.reservation.target, cwd)) return refuse("the phase or its checkout is already taken");
      return replace({ state: "outcome-unknown", reservation: { ...saved.reservation, cwd, ...(checkout && { checkout }) } });
    },
    async saveRoot(session: NonNullable<StartingWorker["session"]>, digest: string) {
      const result = await recordNativeRoot(ctx, saved, session, digest);
      if (result.ok) saved = result.value;
      return result.ok;
    },
    current: () => ctx.controlCurrent?.() && readReservations(ctx.repository)?.some(row => isDeepStrictEqual(row, saved))
      && canDispatch(ctx.repository, saved.reservation.target, saved.reservation.cwd),
    recorded: (id: string) => recordedLaunch(saved.reservation, id),
    async receipt(backgroundId: string, native?: { thread: string; turn: string }) {
      if (!native) {
        const roster = deps.machine?.automatic && deps.agents();
        const job = roster && roster.ok && roster.value.find(a => a.id === backgroundId && a.sessionId.startsWith(backgroundId)
          && a.cwd === saved.reservation.cwd && a.name === workerTitle(saved.reservation.target));
        return (await replace({ ...saved, backgroundId, ...(job && { session: legacyClaudeRef(job.sessionId) }) })).ok;
      }
      const session = { id: native.thread, source: saved.reservation.source };
      if (crewId(session) !== backgroundId) return false;
      return (await recordNativeJob(ctx, saved, { state: "owned", handle: {
        session, turn: native.turn, reservation: saved.reservation,
      } })).ok;
    },
  };
}

export async function releaseBackground(store: RunFileStore, deps: CrewDeps, text: string, receipt: { publication?: Publication; doneTasks?: string[]; entry: LaunchedEntry; agents: readonly Agent[]; recheck?(): boolean; expected?: import("./reservations-document").ReservedWorker }): Promise<Result<boolean> | EditInProgress> {
  const { entry, agents } = receipt;
  try {
    const file = join(dirname(store.path), "reservations.json");
    if (!lstatSync(file, { throwIfNoEntry: false })) return !deps.machine?.automatic && !crewHost() && !entry.id.startsWith("codex-") ? released : refuse("no reservation is recorded for it");
    const current = runIdentity(store, text, deps.machine?.host ?? hostname());
    if (!current || (deps.pass ? !deps.pass.authorized(text) : deps.machine?.automatic && parseRunFile(text).overseer !== ownSessionId(deps.env))) return refuse("this session no longer controls the run");
    const directory = deps.machine?.directory(current.repository) ?? machineDirectory();
    const index = machineIndex(directory);
    if (!index || index.machine !== current.owner.machine || !index.repositories.includes(current.repository)) return refuse("this machine or repository is not enrolled");
    const rows = participant(current.repository, false);
    if (!rows) return refuse("the crew records cannot be read");
    const host = crewHost();
    const matches = rows.workers.filter(row => "handle" in row
      ? crewId(row.handle.session) === entry.id : row.backgroundId === entry.id);
    const [worker] = matches;
    if (receipt.expected && !isDeepStrictEqual(receipt.expected, worker)) return refuse("its reservation changed");
    if (!worker) return !deps.machine?.automatic && !host && !entry.id.startsWith("codex-") ? released : refuse("no reservation is recorded for it");
    if ("handle" in worker && (!host || worker.state !== "owned")) return refuse("only a Codex overseer can close this worker");
    const { reservation: r, session } = "handle" in worker ? worker.handle : worker;
    const version = "handle" in worker ? observedMessage(worker.handle) : undefined;
    if (version === null) return refuse("a message to it is still unconfirmed");
    const observed = agents.filter(a => a.id === entry.id);
    const agent = observed[0];
    if (observed.length !== 1 || !agent || !endedJob(agent) || !agent.sessionId || agent.name !== entry.title || agent.cwd !== r.cwd
      || (session && session.id !== agent.sessionId)) return refuse("its job does not read as finished, or belongs to other work");
    if (r.repository !== current.repository || r.machine !== current.owner.machine || r.user !== current.runner) return refuse("it belongs to another repository, machine or user");
    if (matches.length !== 1 || r.run !== current.run || r.generation !== current.generation
      || !isDeepStrictEqual(r.source, current.owner.session.source) || !parseRunFile(text).launched.some(row => isDeepStrictEqual(row, entry))
      || entry.title !== (r.target.kind === "execute" ? launchTitle(r.target.spec, "execute", r.target.id)
        : [r.target.spec, "babysit", r.target.id].join(" "))) return refuse("its launch and its reservation do not match");
    const ctx = reservationContext(store, deps, current, text);
    ctx.machineCurrent = () => machineIndex(directory)?.revision === index.revision
      && (!("handle" in worker) || observedMessage(worker.handle) === version);
    const publication = receipt.publication;
    const claim = publication?.claim;
    const clear = () => canDispatch(r.repository, r.target, r.cwd);
    if (claim && publication && receipt.expected && deps.machine?.automatic && receipt.recheck) {
      const recheck = receipt.recheck;
      ctx.retireClaim = current => releaseStoppedClaim(gitAt(r.cwd, deps.runner), worker, publication.head,
        claim, () => current() && recheck() && current()) && clear();
    } else {
      const currentRun = ctx.controlCurrent;
      ctx.controlCurrent = () => !!currentRun?.() && (!receipt.expected || clear());
    }
    const closed = { worker, session: session ?? legacyClaudeRef(agent.sessionId), projectDir: ctx.projectDir, runner: deps.runner,
      publishedHead: publication?.head, doneTasks: receipt.doneTasks };
    const removal: Removal = { kind: "released", fact: () => buildLaunchReleased({ ...closed, now: deps.now() }) };
    if ("handle" in worker) {
      if (!host || store.read() !== text || !await betweenWrites(() => host.confirm(worker.handle))) return refuse("its shutdown could not be confirmed");
      if (publication?.pruned) {
        // Check the same publication on every admission, including when other
        // reservations remain. The lease can be contended after confirmation.
        const current = ctx.controlCurrent;
        ctx.controlCurrent = () => !!current?.() && !!receipt.recheck?.() && !!current();
      } else if (receipt.recheck && !receipt.recheck()) return refuse(undelivered);
      return await removeWorker(ctx, worker, removal);
    }
    if (deps.machine?.automatic) {
      const latest = deps.agents();
      if (!session || !latest.ok || !latest.value.some(a => a.id === agent.id && a.sessionId === session.id
        && a.cwd === r.cwd && a.name === entry.title && endedJob(a))) return refuse("its job changed while it was being closed");
    }
    if (receipt.recheck && !receipt.recheck()) return refuse(undelivered);
    return await removeWorker(ctx, worker, removal);
  } catch (error) { return refuse("it could not be checked: " + String(error)); }
}

export async function recordShutdown(store: RunFileStore, deps: CrewDeps, worker: WorkerHandle, shutdown: string) {
  const text = store.read();
  const current = text && deps.machine && runIdentity(store, text, deps.machine.host);
  if (!current || !worker.reservation.checkout || current.generation !== worker.reservation.generation
    || current.run !== worker.reservation.run || current.repository !== worker.reservation.repository) return;
  const ctx = reservationContext(store, deps, current, text);
  return transaction(attemptContext(ctx, store, current.owner.machine), ({ workers }) => {
    const row = workers.find(w => w.state === "owned" && sameWorker(worker, w.handle));
    if (row?.state !== "owned" || !row.handle.reservation.checkout) return CHANGED;
    row.handle.reservation.checkout.shutdown = shutdown;
    return { ok: true, value: true };
  }, undefined, worker.reservation);
}
