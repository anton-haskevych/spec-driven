import { projectWriters } from "./exclusive-project";
import { openExclusive } from "./exclusive-session";
import { join } from "node:path";
import { existsSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { loadRuntimeBoardInputs } from "../../board/load";
import { runWorkerStep } from "../../commands/worker-step";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Runner } from "../../core/run";
import { runFileName } from "../../crew/deps";
import { participant } from "../../crew/machine-participants";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { withWorkspaceReadLease } from "../../workspaces/coordination";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession } from "../identity";
import { verifyWriter, type WriterInstallation } from "../writer-contract";
import { inspectCandidate, type CandidateAssets } from "./candidate";
import { confirmationFile } from "./crew-confirmation";
import { installedCrewRegistry } from "./crew-registry";
import { pending } from "./crew-worker-read";
import type { CodexEntryRequest } from "./entry";
import { readCodexInstallation } from "./installation";
import { enrollment, joinedController } from "./joined-controller";
import type { JoinedCrewPorts } from "./joined-crew";
import { dispatchFor } from "./joined-selection";
import { readEntry } from "./managed-entry-intent";
import { connectPickup } from "./pickup-native";
import { pinWorkerControl } from "./worker-dispatch";
import { helperReports } from "./worker-group-coverage";
import { workerHold, type WorkerCommands } from "./worker-live";
import { nativeWorkerGroups } from "./worker-groups";
import { hasGroupEvidence, pendingGroupStep, witnessCommand, witnessedLeader, witnessedStep } from "./worker-group-proof";
import { observeWorker, type WorkerReads } from "./worker-observe";
import { qualifiedSend } from "./worker-reconnect";
import { pendingEvidence } from "./worker-trial";
import { fileCommits } from "./shared-handoff-scope";
import { executeWorker, commandPending } from "./worker-context";
import { prepareWorkerLane, publishLaneProgress, publishWorkerLane, workerBase } from "./joined-worker-lane";
import { releaseAssignment } from "./joined-work-release";

type BoundWorker = {
  commands?: import("../../publish/managed-lane-checks").LaneCommands;
  generation: string;
  installations: WriterInstallation[];
  runner: Runner;
};

export type WorkerPorts = BoundWorker | Pick<BoundWorker, "runner" | "commands">;

type Host = NonNullable<Awaited<ReturnType<typeof joinedController>>>;
async function assignment(ports: JoinedCrewPorts, host: Host, handle: WorkerHandle) {
  const { controller } = host;
  const { machine } = ports;
  const { reservation, session } = handle;
  const spec = reservation.run === runFileName(undefined) ? null : reservation.target.spec;
  const registry = await installedCrewRegistry({ spec, action: "run" }, undefined, { ...machine, enrollment: undefined, assignment: handle });
  if (!registry.ok) return;
  const read = await withWorkspaceReadLease(machine.cwd, machine.runner, verify => registry.value.read(crypto.randomUUID(), verify));
  const run = read.ok && read.value.controllers[0];
  if (!run || !enrollment(controller, run) || !read.ok) return;
  controller.dispatch = dispatchFor(controller, run, { state: "owned", handle });
  const proof = controller.dispatch && pinWorkerControl(controller, run, handle);
  if (!proof) return;
  const input = qualifiedSend({ state: "outcome-unknown", reservation, session }, [proof.record], controller.installation);
  const data = input && parseJson(input[0].text.split("\n")[1] ?? "");
  const marker = confirmationFile(controller, run);
  const saved = parseJson(readEntry(marker) ?? "");
  if (!input || !isRecord(data) || typeof data.branch !== "string" || typeof data.commit !== "string"
    || !isRecord(saved) || !isRecord(saved.base) || typeof saved.base.head !== "string" || typeof saved.base.branch !== "string"
    || saved.base.url !== controller.originUrl) return;
  return { proof, input, branch: data.branch, start: data.commit, marker, run, tip: read.value.registry.tip,
    base: { branch: saved.base.branch, head: saved.base.head } };
}

type Assignment = NonNullable<Awaited<ReturnType<typeof assignment>>>;
async function active(host: Host, work: Assignment, runningItems?: WorkerReads["runningItems"]) {
  const { session, reservation, turn } = work.proof.handle;
  if (!work.proof.current() || !await host.controller.current()) return false;
  const connected = await connectPickup(host.endpoint);
  if (!connected.ok) return false;
  const rpc = connected.value;
  try {
    const { cwd, revision } = reservation;
    const installed = await readCodexInstallation({ source: session.source, cwd, revision, skillPath: work.input[1].path },
      { source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params) });
    if (!installed.ok || installed.value.root !== host.controller.installation.root) return false;
    const handle = work.proof.handle;
    const seen = await observeWorker(handle, { handle, runningItems, assignment: work.input, ...pendingEvidence(handle),
      read: ({ method, ...params }) => rpc.request(method, params) });
    return seen.ok && seen.value.newestTurn === turn && seen.value.activity === "running" && !seen.value.attention
      && host.bound() && enrollment(host.controller, work.run) && work.proof.current();
  } finally { rpc.close(); }
}

// Only observe the pinned turn while the assigned worker holds the mirror.
// The normal selection path independently reads a fresh snapshot after release.
export async function observeAssignedWork(ports: JoinedCrewPorts, host: Host, spec: string,
  local: NonNullable<ReturnType<typeof participant>>) {
  const [row] = local.workers;
  if (local.workers.length !== 1 || row?.state !== "owned") return pending;
  const { handle } = row;
  if (handle.reservation.target.spec !== spec || handle.reservation.run !== spec) return pending;
  const work = await assignment(ports, host, handle);
  if (!work || work.run.spec !== spec || !await active(host, work))
    return { ok: false, reason: "Crew held. Check the assigned worker turn and active claim." } as const;
  return { ok: true, value: spec + " working " + handle.turn, next: "waiting",
    waiting: async () => !commandPending(host.controller.common) && await active(host, work) } as const;
}

function releaseHelpers(host: Host, work: Assignment) {
  let pin: Awaited<ReturnType<typeof helperReports>>;
  const read = async () => {
    const actions = await liveCommands(host, work);
    const handle = work.proof.handle;
    if (!actions) return;
    const prior = actions[0]?.type === "commandExecution" && actions[0].status === "inProgress" ? actions.slice(1) : actions;
    const opened = await connectPickup(host.endpoint);
    if (!opened.ok) return;
    try {
      const reports = await helperReports(handle, prior, async ({ method, ...params }, signal) =>
        signal.aborted || !host.bound() ? pending : opened.value.request(method, params),
        { archived: false, signal: AbortSignal.timeout(10000) });
      pin ??= reports;
      if (!reports || reports.digest !== pin?.digest || !work.proof.current() || !host.bound()) return;
      return reports.ids.map(id => ({ id, source: handle.session.source, unloaded: reports.unloaded.includes(id) }));
    } finally { opened.value.close(); }
  };
  return { read, digest: () => pin?.digest };
}

async function liveCommands(host: Host, work: Assignment) {
  let items: readonly Record<string, unknown>[] | undefined;
  if (await active(host, work, rows => { items = rows; })) return items;
}

export async function observeGroupRequest(ports: JoinedCrewPorts, host: Host, spec: string, commands: WorkerCommands) {
  const { groups, machine, writerGeneration } = ports;
  if (!groups || !writerGeneration || process.env.GIT_ALLOW_PROTOCOL !== "file") return;
  const workers = participant(machine.native.common)?.workers;
  const row = workers?.[0];
  if (workers?.length !== 1 || row?.state !== "owned" || row.handle.reservation.target.kind !== "execute"
    || row.handle.reservation.target.spec !== spec || row.handle.reservation.run !== spec) return;
  const { controller } = host;
  if (!commandPending(machine.native.common)) return;
  const work = await assignment(ports, host, row.handle);
  if (!work || work.run.spec !== spec) return;
  const kind = pendingGroupStep(work.marker, row.handle);
  if (!kind) return;
  const history = await liveCommands(host, work);
  if (!history || readEntry(join(controller.originUrl, "spec-driven-worker-trial")) !== writerGeneration) return pending;
  const reports = releaseHelpers(host, work);
  if (kind === "handoff" && !await reports.read()) return pending;
  const scope = { handle: row.handle, marker: work.marker, root: controller.installation.root, groups,
    reports: reports.digest(), current: () => host.bound() && work.proof.current() };
  const actions = commands.actions(row.handle, history);
  if (!actions || !witnessCommand(scope, actions)) return workerHold("the native command start and worker process group");
  const waiting = async () => {
    if (!scope.current() || commandPending(controller.common)) return false;
    const busy = () => existsSync(stateDirIn(controller.common, "workspace.lock")) && witnessedLeader(scope, actions[0]!);
    return busy() || await active(host, work) || busy();
  };
  return { ok: true, value: spec + " observed command", next: "waiting", waiting } as const;
}

function context(ports: JoinedCrewPorts, worker: BoundWorker, host: Host, work: Assignment) {
  const { proof, run, branch, base } = work;
  const { handle } = proof;
  const { session: own, reservation: { cwd, machine, user } } = handle;
  const { generation, runner, installations } = worker;
  const { controller } = host;
  const git = gitAt(cwd, runner);
  const origin = controller.originUrl;
  const current = () => host.bound() && proof.current() && enrollment(controller, run)
    && process.env.GIT_ALLOW_PROTOCOL === "file" && readEntry(join(origin, "spec-driven-worker-trial")) === generation
    && [[], ["--push"]].every(flags => {
      const url = git.out(["remote", "get-url", ...flags, "--all", "origin"]);
      return url.ok && url.value === origin;
    });
  const crewWriter = { handle, runFile: runFileName(run.spec ?? undefined), current };
  const holder = { user, host: machine };
  const writer = { own, runner, installations, inspectCandidate, crewWriter, exclusive: controller.exclusive };
  const read = async () => {
    if (!current() || !await active(host, work)) return pending;
    const observed = await loadRuntimeBoardInputs(cwd, { local: false }, ports.board);
    if (!observed.ok) return observed;
    const { snapshot, plans, worktrees } = observed.value;
    const caller = snapshot.sessions.find(s => sameSession(s.ref, own));
    const tree = worktrees.find(t => t.path === cwd);
    if (!caller || caller.parent || caller.continuation || caller.attention || caller.status !== "busy" || caller.cwd !== cwd
      || !tree || tree.branch !== branch || tree.locked || tree.prunable || tree.detached || tree.isMain
      || observed.value.base.branch !== base.branch || observed.value.base.sha !== base.head || plans.pending
      || plans.record.kind !== "read" || !plans.record.live || !current()) return pending;
    return observed;
  };
  return { ...work, original: proof.tip, cwd, git, generation, handle, current, active: () => active(host, work), holder, read, writer,
    prepareLane: prepareWorkerLane, laneProgress: publishLaneProgress, publishLane: publishWorkerLane(worker.commands),
    release: (step: import("../../commands/worker-step").WorkerStep, proof: import("../../commands/release-check").PublishedHandoff) =>
      releaseAssignment(step, proof.lane ? { ...proof, crewOrigin: { path: origin, generation, spec: proof.request.spec } } : proof), ownership: { own, holder, runner, read, now: () => new Date().toISOString(),
      verifyWriter: (verifyLease: import("../../workspaces/coordination").VerifyLease) =>
        verifyWriter({ ...writer, projectDir: cwd, verifyLease }, generation) } };
}

export async function runJoinedWork(input: CodexEntryRequest, ports: JoinedCrewPorts, assets: CandidateAssets, env: Env) {
  const { worker, machine, writer } = ports, { cwd, command, request } = input;
  if (!worker || input.confirmed || input.fromPrep
    || input.continueAt || input.reviewedAt || input.revision !== assets.revision || (input.legacyProjectDir && input.legacyProjectDir !== cwd)
    || input.skill !== join(assets.root, "skills/spec/SKILL.md") || request.mode !== "execute"
    || process.env.GIT_ALLOW_PROTOCOL !== "file" || realpathSync.native(cwd) !== cwd) return workerHold("the worker entry and candidate");
  const rows = participant(machine.native.common)?.workers;
  const row = rows?.[0];
  if (rows?.length !== 1 || row?.state !== "owned") return workerHold("the owned worker reservation");
  const { session, reservation } = row.handle;
  if (session.id !== env.CODEX_THREAD_ID || reservation.cwd !== cwd || reservation.revision !== assets.revision
    || !isDeepStrictEqual(reservation.target, { kind: "execute", spec: request.name, id: request.hint })) return workerHold("the worker identity and requested phase");
  const writers = projectWriters(ports, assets, reservation.target.spec, row.handle);
  if (!writers) return workerHold("project writer participation");
  const trial = writers === "paired" ? undefined : writers;
  if (!trial && (!writer || !("generation" in worker) || worker.generation !== writer.generation)) return workerHold("the assigned writer");
  const controllerEnv = writer?.deps.env ?? env;
  const host = await joinedController(ports, assets, controllerEnv, trial);
  if (!host) return workerHold("the original controller and machine");
  const floor = trial && await openExclusive(trial, host.controller, ports, false);
  const bound = floor ? { runner: worker.runner, commands: worker.commands, generation: floor.generation, installations: floor.installations }
    : !trial && "generation" in worker ? worker : undefined;
  if (!bound) return workerHold("the writer floor");
  const work = await assignment(ports, host, row.handle);
  if (!work) return workerHold("the controller enrollment and dispatch receipt");
  const ctx = context(ports, bound, host, work);
  const head = ctx.git.out(["rev-parse", "HEAD"]);
  const base = workerBase(work.marker, row.handle, work.start);
  if (!head.ok || !base || !fileCommits(ctx.git, base, head.value)) return workerHold("the assigned checkout and commit");
  const step = { ...ctx, head: head.value };
  // Explicit legacy steps cannot downgrade a dispatch that has started recording groups.
  const bounded = !input.legacyProjectDir || !command || hasGroupEvidence(work.marker)
    || (ports.writerGeneration && !ports.processReceipt);
  const groups = ports.groups ?? (bounded ? nativeWorkerGroups : undefined);
  if (!groups) return command ? runWorkerStep(step, command, env) : pending;
  if (bound.generation !== (floor?.generation ?? ports.writerGeneration) || work.run.spec !== reservation.target.spec || !ctx.current()) return workerHold("the current writer and origin");
  const actions = await liveCommands(host, work);
  if (!actions) return workerHold("the active worker turn and assignment");
  const reports = releaseHelpers(host, work);
  if (command?.[0] === "handoff" && !await reports.read()) return workerHold("independent helper reports");
  const scope = { handle: row.handle, marker: work.marker, root: assets.root, groups, reports: reports.digest(), current: ctx.current };
  return witnessedStep(scope, { args: command ?? [], legacy: !!input.legacyProjectDir }, actions,
    async () => await ctx.active() ? executeWorker({ ...step, bounded: true, helpers: reports.read }, ports, command, env) : pending);
}
