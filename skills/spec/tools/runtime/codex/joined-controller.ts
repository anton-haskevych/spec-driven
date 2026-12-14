import type { ExclusiveProject } from "./exclusive-project";
import { registerExclusive } from "./exclusive-session";
import { loadRuntimeBoardInputs } from "../../board/load";
import { mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { machineIndex } from "../../crew/machine-index";
import type { Env } from "../../core/env";
import { validateCapacitySources } from "../../crew/worker-authority";
import { listRunFiles, runFileName, runFileStore } from "../../crew/deps";
import { participant } from "../../crew/machine-participants";
import { managedRunFile } from "../../crew/run-state";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { loadSettings } from "../../playbook/settings";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { stateDirIn } from "../../core/git";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { readEntry } from "./managed-entry-intent";
import type { WorkerRun } from "../../crew/worker-authority";
import { controllerProject, validNative } from "./crew-registry-read";
import { sameSession } from "../identity";
import { capture } from "./active-capture";
import type { CandidateAssets } from "./candidate";
import type { Controller } from "./crew-entry-control";
import { priorDispatchesClosed } from "./joined-close";
import { pending } from "./crew-worker-read";
import type { InstalledSelection } from "./installed-selection";
import type { JoinedCrewPorts } from "./joined-crew";
import { runPairedSession } from "./paired-session";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import { socketInstance, writerInstance } from "./writer-instance";

export interface ControllerWriter {
  generation: string;
  selection: InstalledSelection;
  authorize: Parameters<typeof runPairedSession>[2];
  deps: NonNullable<Parameters<typeof runPairedSession>[3]>;
}

async function participation({ directory, native, observation, cwd, trial: machine }: JoinedCrewPorts["machine"], trial?: ExclusiveProject) {
  if (machine || trial) {
    if (!machine || !trial || machine.spec !== trial.scope.spec || machine.generation !== trial.scope.generation) return false;
    const inventory = await machine.preview();
    return trial.agrees(inventory) && await observation.current();
  }
  const index = machineIndex(directory);
  if (!index || !index.repositories.includes(native.common) || index.machine !== native.holder.host) return false;
  const nonce = crypto.randomUUID();
  const inventory = await observation.observe(nonce, structuredClone(index));
  const { snapshot } = inventory.live;
  return inventory.sample === nonce && validNative(inventory.live, native.own, cwd)
    && validateCapacitySources(index, inventory, snapshot.coverage, snapshot.sessions.map(s => s.ref.source))
    && await observation.current() && machineIndex(directory)?.revision === index.revision;
}

export async function joinedController(ports: JoinedCrewPorts, assets: CandidateAssets, env: Env, trial?: ExclusiveProject) {
  const { machine, daemon } = ports;
  const { cwd, native: { own, holder, common } } = machine;
  const project = () => controllerProject(cwd, machine.native, machine.runner);
  const initial = project();
  if (!initial || !initial.main.isMain || initial.main.detached || initial.main.prunable || !await participation(machine, trial)) return;
  const runtime = await localDaemon(daemon);
  if (!runtime.ok) return;
  const endpoint = runtime.value.socketPath;
  const socket = socketInstance(endpoint);
  if (trial && !await trial.scan(endpoint, false)) return;
  const active = await capture({ cwd, expectedOwn: own, revision: assets.revision, restart: "question" },
    undefined, { env, runner: daemon, connect: connectPickup, observingWorker: trial?.assignment });
  if (!active.ok || !active.value.peerBinding) return;
  const bound = () => isDeepStrictEqual(socket, socketInstance(endpoint))
    && (controller.exclusive?.current() ?? trial?.current() ?? true);
  const configured = async () => isDeepStrictEqual(runtime, await localDaemon(daemon)) && bound();
  const controller: Controller = {
    ...active.value, cwd, common, origin: initial.origin, originUrl: initial.originUrl,
    owner: { session: own, machine: holder.host, user: holder.user },
    installation: { ...assets, source: LOCAL_CODEX, skill: join(assets.root, "skills/spec/SKILL.md") },
    admissionCurrent(rows, sample) {
      return priorDispatchesClosed(common, rows) && rows.every(row => {
        if (row.state !== "owned" || row.handle.reservation.revision !== assets.revision) return false;
        const { session, reservation } = row.handle;
        const live = sample.inputs.snapshot.sessions.filter(s => sameSession(s.ref, session));
        const root = live[0];
        return live.length === 1 && root?.cwd === reservation.cwd && !root.parent && !root.continuation && root.status !== "shell";
      });
    },
    async current() {
      return await configured() && (!trial || !!await trial.scan(endpoint, false))
        && (await active.value.refresh()).ok && bound() && isDeepStrictEqual(initial, project());
    },
  };
  if (await controller.current()) return { controller, runtime: runtime.value, endpoint, bound, configured };
}

function vacant(ports: JoinedCrewPorts) {
  const { cwd, runner, native } = ports.machine;
  const files = listRunFiles(cwd, runner);
  const local = participant(native.common);
  return files.ok && !files.value.length && local && !local.workers.length && !local.claims.length;
}

export async function registerController(spec: string | null, controller: Controller, ports: JoinedCrewPorts, authority: import("./crew-worker-read").CrewWorkerAuthority,
  exclusive?: { project: ExclusiveProject; endpoint: string; env: Env }) {
  if (!vacant(ports)) return pending;
  const registered = exclusive ? await registerExclusive(exclusive.project, controller, ports, exclusive.endpoint, exclusive.env)
    : await registerPair(spec, controller, ports);
  if (!registered.ok) return registered;
  if (registered.value.kind !== "registered") return pending;
  const { cwd, runner } = ports.machine;
  return withWorkspaceLease(cwd, runner, async verify => {
    const store = runFileStore(cwd, runner, spec ?? undefined);
    if (!store.ok || !await controller.current() || !vacant(ports)) return pending;
    const { workers, babysitters } = loadSettings(cwd).crew;
    const text = managedRunFile({ spec: spec ?? undefined, runner: controller.owner.user, started: new Date().toISOString(), caps: { workers, babysitters } });
    const dir = dirname(store.value.path);
    mkdirSync(dir, { recursive: true });
    if (realpathSync(dir) !== dir || !verify().ok || !createExclusive(store.value.path, text, crypto.randomUUID())) return pending;
    const observed = await authority.read(crypto.randomUUID(), verify);
    if (!observed.ok || observed.value.registry.tip !== registered.value.sha || !await controller.current()) return pending;
    const [run] = observed.value.controllers;
    if (!run || !verify().ok || !enrollment(controller, run, true)) return pending;
    return verify();
  });
}

async function registerPair(spec: string | null, controller: Controller, ports: JoinedCrewPorts) {
  const { writer, machine: { cwd } } = ports;
  if (!writer) return pending;
  const { selection, authorize } = writer;
  if (selection.cwd !== cwd || selection.executionPath !== controller.executionPath
    || selection.revision !== controller.installation.revision || !sameSession(selection.expectedOwn, controller.owner.session)) return pending;
  const guard: ControllerWriter["authorize"] = async scope => {
    if (scope.runtime !== "codex" || scope.common !== controller.common || scope.selectionId !== controller.selectionId
      || scope.holder.user !== controller.owner.user || scope.holder.host !== controller.owner.machine
      || !sameSession(scope.own, controller.owner.session) || !await controller.current() || !vacant(ports)) return pending;
    return authorize(scope);
  };
  return register(spec, ports, writer, guard);
}

async function register(spec: string | null, ports: JoinedCrewPorts, writer: ControllerWriter, guard: ControllerWriter["authorize"]) {
  const { selection, generation, deps } = writer;
  if (spec === null) {
    const loaded = await loadRuntimeBoardInputs(ports.machine.cwd, { local: false }, ports.board);
    if (!loaded.ok) return pending;
    const { record, pending: queued } = loaded.value.plans;
    if (queued || record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return pending;
    return runPairedSession(selection, { action: "register-board", spec, generation, tip: record.view.tip.sha }, guard, deps);
  }
  const notice = await runPairedSession(selection, { spec, generation, action: "notice" }, guard, deps);
  if (!notice.ok || notice.value.kind !== "notice" || notice.value.receipt.sessionVersion) return pending;
  return runPairedSession(selection, {
    spec, generation, action: "register", mode: "overseer", receipt: notice.value.receipt,
  }, guard, deps);
}

export function enrollment(controller: Controller, run: WorkerRun, create = false) {
  const { binding, originalTurn, selectionId, executionPath, installation, owner, origin, common } = controller;
  if (controller.delivery || !run.capacityScope || selectionId !== originalTurn || !isDeepStrictEqual(owner, run.owner)
    || common !== run.repository || !controller.peerBinding) return false;
  const file = stateDirIn(common, "crew-request-" + run.generation + ".json");
  const path = stateDirIn(common, "crew", runFileName(run.spec ?? undefined));
  const observed = writerInstance(path);
  const saved = parseJson(readEntry(file) ?? "");
  const instance = !create && isRecord(saved) && Array.isArray(saved.instance) ? saved.instance : observed;
  if (!isDeepStrictEqual(instance.slice(0, 3), observed.slice(0, 3))) return false;
  const floor = controller.exclusive;
  if (floor && !floor.current()) return false;
  const text = JSON.stringify({ run, binding, originalTurn, executionPath, installation, origin, peer: controller.peerBinding, instance,
    ...(floor && { writer: floor.enrollment }) });
  if (create && !createExclusive(file, text, crypto.randomUUID())) return false;
  return readEntry(file) === text;
}
