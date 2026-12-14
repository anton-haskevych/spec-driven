import { stateDirIn } from "../../core/git";
import { readEntry } from "./managed-entry-intent";
import { projectWriters } from "./exclusive-project";
import { openExclusive } from "./exclusive-session";
import type { HeldPrReader } from "../../launch/pr-inspection";
import { WorkerCommands } from "./worker-live";
import type { ProbeRpc } from "./probe-rpc";
import { connectPickup } from "./pickup-native";
import { finishCrew } from "./joined-finish";
import { installedCrew, interruptedDispatch } from "./installed-crew";
import type { SessionRef } from "../sessions";
import { installedDelegation } from "./installed-delegation";
import { systemClock, type PollClock } from "../../pr/babysit/poll";
import { participant } from "../../crew/machine-participants";
import { join } from "node:path";
import type { RuntimeBoardRunners } from "../../board/load";
import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import type { AsyncRunner } from "../../core/run";
import { listRunFiles } from "../../crew/deps";
import { crewStatusReport } from "../../crew/managed-status";
import { SPEC_NAME } from "../../launch/title";
import type { CandidateAssets } from "./candidate";
import { selectedRequest } from "./crew-confirmation";
import type { Controller, CrewRequest } from "./crew-entry-control";
import { installedCrewRegistry, type InstalledMachine } from "./crew-registry";
import { observeInstalledCrewWorker, runInstalledCrewWorker } from "./crew-worker";
import { workerConnection, type InstalledWorkerReader } from "./crew-worker-host";
import { pending, type WorkerWorld, type CrewWorkerAuthority } from "./crew-worker-read";
import type { CodexEntryRequest, CodexEntryDeps } from "./entry";
import { enrollment, joinedController, registerController, type ControllerWriter } from "./joined-controller";
import { followJoined, type JoinedControl } from "./joined-follow";
import { nativeWorkerGroups } from "./worker-groups";
import { observeGroupRequest, observeAssignedWork, runJoinedWork, type WorkerPorts } from "./joined-work";
import { followPr, type PrSimulation } from "./joined-pr-follow";
import { selectJoined } from "./joined-selection";

export interface JoinedCrewPorts extends JoinedControl {
  machine: InstalledMachine;
  clock?: Pick<PollClock, "sleep">;
  daemon: AsyncRunner;
  board: RuntimeBoardRunners;
  pr?: HeldPrReader;
  simulation?: PrSimulation;
  writer?: ControllerWriter;
  worker?: WorkerPorts;
}

function selected(input: CodexEntryRequest, controller: Controller, request: CrewRequest, status: boolean) {
  const { executionPath, installation } = controller;
  if (executionPath !== (input.skill ?? installation.skill)) return false;
  if (!status) return selectedRequest(controller, request);
  const canonical = executionPath === installation.skill;
  return (canonical || executionPath === join(installation.root, "skills/spec-status/SKILL.md"))
    && controller.matchesRequest(request.spec === null ? "status" : (canonical ? "status " : "") + request.spec);
}

export async function runJoinedEntry(input: CodexEntryRequest, deps: CodexEntryDeps, actor: SessionRef) {
  const { assets, env } = deps;
  const resolved = deps.crew ? { ok: true, value: deps.crew } as const : await installedCrew(input, actor);
  if (!resolved.ok) return resolved;
  const crew = resolved.value;
  const joined = new JoinedCrew(crew);
  if (input.legacyProjectDir || input.request.mode !== "oversee-crew") return joined.run(input, assets, env);
  if (!input.request.name || input.command || !input.skill) return pending;
  try {
    const events: string[] = [];
    for (;;) {
      let pass = await joined.run(input, assets, env);
      if (!pass.ok && crew.machine.trial) {
        const recovery = interruptedDispatch(crew.machine, input.request.name);
        if (recovery) {
          const checked = await joined.run({ ...input, command: recovery }, assets, env);
          pass = checked.ok ? checked : { ok: false, reason: pass.reason + "\nRecovery held. " + checked.reason };
        }
      }
      if (!pass.ok) return { ok: false, reason: [...events, pass.reason].join("\n") } as const;
      if (!pass.next) return { ok: true, value: [...events, pass.value].join("\n") } as const;
      if (pass.next !== "waiting") events.push(pass.value);
      if (pass.next !== "select") {
        do { await (crew.clock ?? systemClock).sleep(2000); } while (pass.waiting && await pass.waiting());
      }
    }
  } finally { joined.close(); }
}

type CrewPass = Result<string> & { next?: "observe" | "waiting" | "select"; waiting?(): Promise<boolean> };

class JoinedCrew {
  private subscription?: { endpoint: string; rpc: ProbeRpc };
  private readonly commands = new WorkerCommands();
  constructor(private readonly ports: JoinedCrewPorts) {}
  close() { this.subscription?.rpc.close(); }
  // Only the socket that creates the worker reliably receives live commands.
  private async subscribe(endpoint: string) {
    if (!this.subscription) {
      const opened = await connectPickup(endpoint, frame => {
        if (frame.method !== "item/started" && frame.method !== "item/completed") return;
        const row = participant(this.ports.machine.native.common)?.workers[0];
        this.commands.observe(frame, row && ("handle" in row ? row.handle.session.id : row.session?.id));
      }, () => this.commands.disconnect());
      if (!opened.ok) return false;
      this.subscription = { endpoint, rpc: opened.value };
    }
    return this.subscription.endpoint === endpoint;
  }

  async run(input: CodexEntryRequest, assets: CandidateAssets, env: Env): Promise<CrewPass> {
    let ports = this.ports;
    try {
      const { name: spec = null, mode, hint } = input.request;
      if (mode === "execute") return await runJoinedWork(input, ports, assets, env);
      const status = mode === "status";
      const [crew, action, name, id] = input.command ?? [];
      if (input.command && (status || crew !== "crew" || action !== "check" || input.command.length !== 4 || !name || !id)) return pending;
      const check = name && id ? { spec: name, id } : undefined;
      const { machine } = ports;
      if ((spec === null ? !!hint : !SPEC_NAME.test(spec)) || input.confirmed || input.revision !== assets.revision || input.cwd !== machine.cwd
        || input.continueAt || input.reviewedAt || input.fromPrep
        || (!status && mode !== "oversee-crew") || (hint && (status || hint !== "hold"))) return pending;
      const request: CrewRequest = { action: "run", spec, choices: [],
        ...(hint && { mode: "hold" }) };
      const fresh = !status && !check;
      const opened = await this.open({ input, assets, env }, request, fresh);
      if (!opened.ok) return opened;
      const { host, registry, trial, ports: active } = opened.value;
      const { controller, endpoint } = host;
      ports = active.writerGeneration && !active.groups && !active.processReceipt ? { ...active, groups: nativeWorkerGroups } : active;
      const sampled = fresh && spec && await observeGroupRequest(ports, host, spec, this.commands);
      if (sampled) return sampled;
      if (!status && spec && !check) {
        const local = participant(machine.native.common);
        if (local?.claims.length) return await observeAssignedWork(ports, host, spec, local);
      }
      const selection = await selectJoined(spec, controller, registry.value, { ports, endpoint, status, check, hold: request.mode === "hold" });
      if (!selection.ok) return selection;
      const pass = selection.value;
      if ("sitter" in pass && pass.sitter) return trial ? pending : await followPr(pass, { host, request, authority: registry.value, ports });
      if ("handle" in pass && pass.handle) {
        if (status) return pending;
        return await followJoined(pass, { host, request, authority: registry.value, ports });
      }
      if (status && pass.check) return { ok: true, value: crewStatusReport(spec ?? "Board", pass.check) };
      if (trial && pass.choice?.target.kind === "babysit") return pending;
      if (!("choice" in pass) || !pass.choice) {
        if (trial && !input.legacyProjectDir && pass.check?.kind === "idle" && pass.check.state === "running"
          && !pass.check.workers.length && !pass.check.reviews.length && !pass.check.offers.length) {
          if (!machine.trial?.retirement?.finish || !await machine.retire?.())
            return { ok: false, reason: "Crew held. Cannot verify all worker closes and controller retirement. Preserve the original run." };
          return { ok: true, value: spec + " crew finished. Registration ended and machine enrollment restored. PR held." };
        }
        if (pass.check?.reviews.length || (!input.legacyProjectDir && pass.check && !pass.check.workers.length)) return { ok: true, value: crewStatusReport(spec ?? "Board", pass.check) };
        return pending;
      }
      return await this.dispatch(request, host, { ...pass, choice: pass.choice }, registry.value);
    } catch { return pending; }
  }

  private async open(context: { input: CodexEntryRequest; assets: CandidateAssets; env: Env }, request: CrewRequest, fresh: boolean) {
    const { input, assets, env } = context;
    const { spec } = request;
    const status = input.request.mode === "status";
    let ports = this.ports;
    const { machine } = ports;
    const writers = projectWriters(ports, assets, spec);
    if (!writers) return { ok: false, reason: "Cannot verify project writers. Preserve the run and check the local origin, candidate and participation." } as const;
    const trial = writers === "paired" ? undefined : writers;
    if (!!trial !== !!machine.trial || (trial && !fresh && !machine.observation.exclusive?.())) return pending;
    const resolve = () => installedCrewRegistry(request, undefined, fresh ? machine : { ...machine, enrollment: undefined });
    const prior = trial ? undefined : await resolve();
    if (prior && !prior.ok) return prior;
    const host = await joinedController(ports, assets, env, trial);
    if (!host || !selected(input, host.controller, request, status)) return pending;
    const { controller, endpoint } = host;
    if (trial && !status && !input.legacyProjectDir && !await this.subscribe(endpoint)) return pending;
    const registry = prior ?? await resolve();
    if (!registry.ok) return registry;
    const files = listRunFiles(machine.cwd, machine.runner);
    if (!files.ok) return files;
    const initialize = !files.value.length;
    if (initialize && !fresh) return pending;
    if (trial && !status) {
      const floor = await openExclusive(trial, controller, ports, initialize);
      if (machine.trial && initialize) machine.trial.retirement = {
        current: controller.current,
        verified: completed => !completed && trial.initial() && (floor ? floor.current()
          : readEntry(stateDirIn(controller.common, "writer-floor.json")) === undefined),
      };
      if (!floor) {
        if (initialize) await machine.retire?.();
        return { ok: false, reason: "Cannot verify the exclusive writer floor. Preserve registration and reconcile the original controller." } as const;
      }
      ports = { ...ports, writerGeneration: floor.generation };
    }
    if (initialize) {
      const registered = await registerController(spec, controller, ports, registry.value, trial && { project: trial, endpoint, env });
      if (!registered.ok) {
        if (trial) await machine.retire?.();
        return registered;
      }
    }
    if (!status) controller.enrolled = run => {
      if (!enrollment(controller, run)) return false;
      if (trial && machine.trial) machine.trial.retirement = { current: controller.current,
        verified: completed => completed && enrollment(controller, run),
        finish: !input.legacyProjectDir && ports.board.crewOrigin ? finishCrew(machine, controller, run) : undefined };
      return true;
    };
    return { ok: true, value: { host, registry, trial, ports } } as const;
  }

  private async dispatch(request: CrewRequest, host: NonNullable<Awaited<ReturnType<typeof joinedController>>>,
    pass: { choice: CrewRequest["choices"][number]; board: WorkerWorld["board"]; recovering: boolean },
    authority: CrewWorkerAuthority): Promise<CrewPass> {
    const { machine, board: { crewOrigin } } = this.ports;
    const { controller } = host;
    const { choice, board, recovering } = pass;
    if (!recovering && !this.commands.available()) return pending;
    request.choices = [choice];
    const read: InstalledWorkerReader = async () => ({ ok: true, value: {
      controller, runner: machine.runner, runtime: host.runtime, authority,
      connect: workerConnection({ ...host, choice, request, pr: this.ports.pr, runner: machine.runner,
        creator: !recovering && choice.target.kind === "execute" ? this.subscription?.rpc : undefined,
        processReceipt: choice.target.kind === "babysit" ? this.ports.shutdown?.processes : undefined, executionShipInBrief: true, readers: { read: board } }),
    } });
    const source = { machine: { ...machine, enrollment: undefined }, read };
    if (crewOrigin && choice.target.kind === "execute" && !recovering && !machine.delegation) {
      const { spec, generation, path } = crewOrigin;
      if (spec !== request.spec || path !== controller.originUrl) return pending;
      const { root, version, revision } = controller.installation;
      const { machine: hostname, user } = controller.owner;
      source.machine.delegation = installedDelegation(machine.directory, {
        spec, generation, candidate: { root, version, revision }, common: controller.common, daemon: host.runtime,
      }, { machine: hostname, user, cwd: choice.assignment.path });
      if (!source.machine.delegation) return { ok: false, reason: "Crew held. Cannot verify native delegation for this launch configuration." };
    }
    const result = recovering ? await observeInstalledCrewWorker(request, undefined, source) : await runInstalledCrewWorker(request, source);
    if (!result.ok) return result;
    const { value } = result;
    if (value.kind === "question") return pending;
    if (!("worker" in value) || value.worker.state !== "owned") return pending;
    const { session, turn, reservation } = value.worker.handle;
    const unit = reservation.target.kind === "execute" ? "phase" : "PR group";
    const status = [reservation.target.spec, unit, reservation.target.id, value.kind, "slot", reservation.slot, "held", session.id, turn];
    if (reservation.heldPr && value.kind === "close-out" && value.verdict.kind === "ok") status.push(value.verdict.report);
    const next = reservation.target.kind === "execute" && value.kind === "wait" ? "observe" : undefined;
    return { ok: true, value: status.join(" "), next };
  }
}
