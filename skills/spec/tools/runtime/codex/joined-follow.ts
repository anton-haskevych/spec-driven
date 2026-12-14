import type { RuntimeBoardInputs } from "../../board/load";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import type { DecisionPorts } from "../../crew/intervention";
import { managedTick, type ManagedTickContext } from "../../crew/managed-tick";
import { managedWait } from "../../crew/managed-wait";
import { managedWorldReader } from "../../crew/managed-world";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { workerRecordChanges } from "./worker-record-changes";
import { systemClock } from "../../pr/babysit/poll";
import { gitRecordPort } from "../../record/ref";
import { confirmationFile, workerConfirmation } from "./crew-confirmation";
import type { CrewEntryPorts, CrewRequest } from "./crew-entry-control";
import { workerConnection } from "./crew-worker-host";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import type { joinedController } from "./joined-controller";
import { readEntry } from "./managed-entry-intent";
import { recordJoinedClose, stageJoinedClose } from "./joined-close";
import { WorkerGroupCoverage } from "./worker-group-coverage";
import { workerArchive } from "./worker-archive";
import { cleanupChecks, type WorkerCleanup } from "./worker-cleanup";
import { pinWorkerControl, type ControlProof } from "./worker-dispatch";
import { ordinaryActivity, type WorkerHistory } from "./worker-activity";
import { observeWorker, type WorkerReads } from "./worker-observe";
import { WorkerProcessReceipt } from "./worker-processes";
import { qualifiedSend } from "./worker-reconnect";
import { workerPublication } from "./worker-publication";
import { pendingEvidence, workerTrial } from "./worker-trial";

export interface JoinedControl {
  groups?: import("./worker-groups").WorkerGroups;
  writerGeneration?: string;
  processReceipt?: WorkerProcessReceipt;
  decisions?: Omit<DecisionPorts, "record">;
  shutdown?: Pick<WorkerCleanup, "archive"> & { processes: WorkerProcessReceipt; writerGeneration: string };
}

interface Pass {
  handle: WorkerHandle;
  peers: WorkerHandle[];
  ctx: ManagedTickContext;
  board: WorkerWorld["board"];
  inputs: RuntimeBoardInputs;
}

interface Binding {
  host: NonNullable<Awaited<ReturnType<typeof joinedController>>>;
  request: CrewRequest;
  authority: CrewWorkerAuthority;
  ports: JoinedControl;
}

function assigned({ handle, inputs }: Pass, proof: ControlProof, binding: Binding) {
  const { reservation, session } = handle;
  const { target } = reservation;
  const { controller } = binding.host;
  const input = qualifiedSend({ state: "outcome-unknown", reservation, session }, [proof.record], controller.installation);
  const data = input && parseJson(input[0].text.split("\n")[1] ?? "");
  const plan = inputs.plans.joined(target.spec);
  if (!plan || !input || !isRecord(data) || typeof data.branch !== "string" || typeof data.commit !== "string") return;
  const base = { url: controller.originUrl, branch: inputs.base.branch, head: inputs.base.sha };
  const assignment = { base, branch: data.branch, head: data.commit, path: reservation.cwd };
  const choice: ManagedChoice = { assignment, owner: plan.spec.owner ?? null, hold: false, host: "codex", target };
  return { choice, input, request: { ...binding.request, choices: [choice] } };
}

function currentRecord(pass: Pass, proof: ControlProof, controller: Binding["host"]["controller"],
  publication: ReturnType<typeof workerPublication>) {
  const { ctx, handle } = pass;
  const { record } = pass.inputs.plans;
  if (record.kind !== "read" || record.view.tip.kind !== "at") return false;
  if (publication ? !publication.follows(proof.tip) : !workerRecordChanges(gitAt(ctx.projectDir, ctx.runner), handle, proof.tip,
    { view: record.view, tip: record.view.tip.sha, stage: "decision", peers: pass.peers,
      controller: { ref: controller.owner.session, host: controller.owner.machine } })) return false;
  return true;
}

export async function followJoined(pass: Pass, binding: Binding) {
  const { ctx, handle, board } = pass;
  const { host, authority, ports } = binding;
  const { controller } = host;
  const proof = pinWorkerControl(controller, ctx.expected, handle);
  const start = proof && assigned(pass, proof, binding);
  if (!proof || !start) return pending;
  const generation = ports.writerGeneration;
  const publication = generation ? workerPublication(controller, handle, start.choice.assignment,
    { joined: true, generation }, ctx.runner) : undefined;
  if (!currentRecord(pass, proof, controller, publication)) return pending;
  const { request, input, choice } = start;
  const connect = workerConnection({ ...host, choice, request, observing: true, runner: ctx.runner, executionShipInBrief: true, readers: { read: board } });
  const linked = await connect();
  if (!linked.ok) return pending;
  try {
    const { world, observe } = linked.value;
    const sample = crewWorkerReader(controller, request.spec, authority, world, publication && { restart: publication });
    const read: CrewEntryPorts["read"] = async (...args) => {
      const fresh = await sample(...args);
      if (!fresh.ok || !proof.current() || !await controller.current()) return pending;
      const marker = workerConfirmation(controller, request, fresh.value, ctx.sharedMachineDir,
        { head: publication?.head ?? choice.assignment.head, originalTip: proof.tip });
      if (!marker || readEntry(marker.file) !== marker.text || !proof.current()) return pending;
      return fresh;
    };
    const groups = publication && ports.groups && !ports.processReceipt ? new WorkerGroupCoverage({
      groups: ports.groups, marker: confirmationFile(controller, ctx.expected), root: controller.installation.root, handle, current: () => host.bound() && proof.current(),
    }, publication) : undefined;
    const cleanup = publication && cleanupChecks(read, { ...publication, groups }, handle, choice.assignment, gitAt(handle.reservation.cwd, ctx.runner));
    const activity = activityReader(handle, ports, linked.value.history, groups);
    const checks = { read: managedWorldReader([], cleanup?.read ?? read), observers: [{ handle, observe: (current: WorkerHandle, signal: AbortSignal) => activity.observe(current, {
        handle, assignment: input, read: observe,
        closeOut: cleanup?.closeOut(handle) ?? pendingEvidence(handle).closeOut,
      }, signal) }] };
    const waited = await managedWait(ctx, checks, { intervalMs: 100, timeoutMs: 100, clock: systemClock });
    if (!waited.ok || !proof.current()) return pending;
    const decisions = decisionPorts(ctx, ports.decisions, proof, host.bound);
    const tick = await managedTick(ctx, { ...checks, launch: async () => undefined, decisions });
    if (!tick.ok || tick.value.length || !proof.current()) return pending;
    const row = tick.check.workers.find(r => "handle" in r.worker && sameWorker(r.worker.handle, handle));
    if (publication && generation && !tick.decisions?.length && row?.kind === "close-out" && row.verdict.kind === "ok") {
      return closeJoined(pass, binding, { connect, choice, generation, publication, input, groups });
    }
    return { ok: true, next: row?.kind === "wait" && !tick.decisions?.length ? "waiting" : undefined, value: [handle.reservation.target.spec, "slot", handle.reservation.slot, "held", tick.check.kind,
      ...(row?.kind === "attention" ? [activity.reason(row.reason)] : []),
      ...(tick.decisions ?? []).map(d => d.kind)].join(" ") } as const;
  } finally { linked.value.close(); }
}

function activityReader(handle: WorkerHandle, ports: JoinedControl, read: WorkerHistory, groups?: WorkerGroupCoverage) {
  let detail: string | undefined;
  const processes: WorkerReads["processes"] = async (signal, actions, activity) => {
    detail = undefined;
    const receipt = ports.processReceipt;
    if (receipt) return WorkerProcessReceipt.check(receipt, handle, signal, actions, activity);
    if (activity === "completed") {
      try {
        if (groups) {
          const proof = await groups.inspect(actions, read, signal);
          if (proof === "present") detail = "worker process group present";
          else if (proof) return { ok: true, value: { handle, foreground: "clear", descendants: "clear" } };
          if (detail) return pending;
        }
        const { reason, foreground, descendants } = await ordinaryActivity(handle, actions, read, signal);
        detail = reason;
        return { ok: true, value: { handle, foreground, descendants } };
      } catch { detail = "native activity unverified"; }
    }
    return pending;
  };
  const observe = async (current: WorkerHandle, reads: Omit<WorkerReads, "processes">, signal: AbortSignal) => {
    const result = await observeWorker(current, { ...reads, processes }, signal);
    if (result.ok && result.value.children?.yielded === "present") detail = "worker terminal present";
    return result;
  };
  return { observe, reason: (reason: string) => reason === "process cleanup unverified" ? detail ?? reason : reason };
}

function decisionPorts(ctx: ManagedTickContext, ports: JoinedControl["decisions"], proof: ControlProof, bound: () => boolean): DecisionPorts | undefined {
  if (!ports || process.env.GIT_ALLOW_PROTOCOL !== "file") return;
  const record = gitRecordPort(gitAt(ctx.projectDir, ctx.runner));
  if (!record) return;
  return {
    record, now: () => ports.now(), authority: binding => ports.authority(binding),
    notify: n => ports.notify(n), reconcile: id => ports.reconcile(id),
    writerCurrent: (run, tip) => bound() && proof.current() && ports.writerCurrent(run, tip) && proof.current() && bound(),
  };
}

interface Close {
  groups?: WorkerGroupCoverage;
  choice: ManagedChoice;
  connect: ReturnType<typeof workerConnection>;
  generation: string;
  input: NonNullable<WorkerReads["assignment"]>;
  publication: NonNullable<ReturnType<typeof workerPublication>>;
}

async function closeJoined({ ctx, handle }: Pass, { host, authority, ports }: Binding, close: Close) {
  const { connect, choice, generation, publication, input, groups } = close;
  const { controller } = host;
  const marker = confirmationFile(controller, ctx.expected);
  const processReceipt = ports.processReceipt;
  if (!publication.footer || (!processReceipt && !groups)) return pending;
  const footer = publication.footer;
  const follow = workerTrial(ctx, controller, authority, handle, choice.assignment, async () => {
    const opened = await connect();
    if (!opened.ok) return opened;
    const { history, archiveThread } = opened.value;
    const native = workerArchive({ handle, assignment: input, receipt: processReceipt, groups, footer, history, archiveThread,
      current: () => controller.current() });
    return { ok: true, value: { ...opened.value, processReceipt, groups, archived: native.archived,
      beforeRemoval: row => host.bound() && publication.current() && stageJoinedClose(marker, row, publication.head, native.acknowledgment()),
      cleanup: { joined: true, writerGeneration: generation, archive: native.archive } } };
  });
  const result = await follow("archive");
  if (!result.ok || result.value.kind !== "closed" || !("archiveReceipt" in result)) return pending;
  if (!host.bound() || !recordJoinedClose(marker, handle, publication.head, result.archiveReceipt)) return pending;
  return { ok: true, next: "select", value: handle.reservation.target.spec + " closed " + publication.head } as const;
}
