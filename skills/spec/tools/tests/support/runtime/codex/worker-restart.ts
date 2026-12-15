import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../../../claims/atomic-file";
import { isRecord } from "../../../../core/frontmatter";
import { gitAt, stateDirIn } from "../../../../core/git";
import { parseJson } from "../../../../core/json";
import type { Runner } from "../../../../core/run";
import { findCrewLine } from "../../../../crew/crew-line";
import { managedWorldCovered } from "../../crew/managed-world";
import { reservationInstance } from "../../../../crew/reservation-instance";
import { reservationDocument, reservationOf } from "../../../../crew/reservations-document";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { withWorkspaceLease } from "../../../../workspaces/coordination";
import { sameSession } from "../../../../runtime/identity";
import { retireDeliveryIntent } from "./crew-delivery-receipt";
import { confirmationFile, workerConfirmation, type Controller, type CrewEntryPorts, type CrewRequest } from "./crew-entry-control";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { verifiedHandoff } from "./worker-cleanup";
import { decisionReader, type DecisionReader } from "./worker-decision";
import { WorkerProcessReceipt } from "./worker-processes";
import { dispatchReader, partialRoot, pinWorkerControl, startReceipt } from "./worker-dispatch";
import { runWorkerLifecycle } from "./worker-lifecycle";
import { workerPublication, type WorkerPublication } from "./worker-publication";
import type { WorkerReconnectPorts, WorkerTrial } from "./worker-reconnect";
import { pendingEvidence } from "./worker-trial";
import { workerHelper } from "./worker-helper";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

type Read = CrewEntryPorts["read"];
type Sample = Extract<Awaited<ReturnType<Read>>, { ok: true }>["value"];

function reserved(request: CrewRequest, controller: Controller) {
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  if (realpathSync.native(file) !== file) return;
  const rows = reservationDocument(readEntry(file) ?? "", controller.common);
  const worker = rows?.find(row => reservationOf(row).cwd === request.choices[0]?.assignment.path);
  if ((controller.delivery && rows?.length !== 1) || worker?.state !== "owned") return;
  const { handle } = worker;
  const { cwd, target } = handle.reservation;
  const choice = request.choices[0];
  if (!choice || cwd !== choice.assignment.path || !isDeepStrictEqual(target, choice.target)) return;
  return { file, handle, instance: controller.delivery ? writerInstance(file) : reservationInstance(file, worker) };
}

function verifiedTip(sample: Sample, request: CrewRequest) {
  const { registry, inputs } = sample;
  const { record } = inputs.plans;
  const [choice] = request.choices;
  if (!choice || !registry?.identity || !managedWorldCovered(sample) || !inputs.remoteDocuments
    || record.kind !== "read"
    || record.view.tip.kind !== "at" || registry.tip !== record.view.tip.sha) return;
  const { target, assignment } = choice;
  const claims = [...inputs.documents, ...inputs.remoteDocuments.map(d => d.document)];
  if (request.spec !== null && (claims.length || inputs.claimedWorktreePaths.size)) return;
  if (inputs.claimedWorktreePaths.has(assignment.path) || claims.some(({ claim }) =>
    claim.spec === target.spec || claim.workspace === assignment.path || claim.branch === assignment.branch)) return;
  return registry.tip;
}

function receipt(request: CrewRequest, controller: Controller, machine: string, sample: Sample, publication?: WorkerPublication,
  worker = reserved(request, controller)) {
  const current = verifiedTip(sample, request);
  if (!current) return;
  if (!worker) return;
  const { handle, instance } = worker;
  let tip = current;
  if (publication) {
    const start = parseJson(readEntry(confirmationFile(controller, sample.current) + ".worker") ?? "");
    if (!isRecord(start) || start.schema !== 2 || typeof start.tip !== "string"
      || publication.tip !== tip || !publication.follows(start.tip)) return;
    tip = start.tip;
  }
  const marker = workerConfirmation(controller, request, sample, machine,
    publication && { head: publication.head, originalTip: tip });
  if (!marker || realpathSync.native(marker.file) !== marker.file || readEntry(marker.file) !== marker.text) return;
  return startReceipt(controller, marker, { handle, instance, tip, scoped: !!sample.current.capacityScope && !controller.delivery });
}

// Pin the original owned row before replacing it with archive intent. The
// approval, controller and start receipt must still match after that write.
export function deliveryStart(request: CrewRequest, controller: Controller, machine: string) {
  const worker = reserved(request, controller);
  if (!worker || !controller.delivery) return;
  return { ...worker, matches(sample: Sample) {
    const saved = receipt(request, controller, machine, sample, undefined, worker);
    return !!saved && readEntry(saved.file) === saved.text;
  } };
}

export function recordWorkerStart(request: CrewRequest, controller: Controller, runner: Runner,
  ports: Pick<CrewEntryPorts, "read" | "sharedMachineDir">, launched: WorkerHandle) {
  return withWorkspaceLease(controller.cwd, runner, async verify => {
    const result = await ports.read(crypto.randomUUID(), verify);
    if (!result.ok || !await controller.current() || !verify().ok) return pending;
    const saved = receipt(request, controller, ports.sharedMachineDir, result.value);
    if (!saved || !isDeepStrictEqual(launched, saved.handle)
      || !createExclusive(saved.file, saved.text, crypto.randomUUID())) return pending;
    if (controller.delivery) retireDeliveryIntent(launched);
    return { ok: true, value: true };
  }).catch(() => pending);
}

interface Observer extends DecisionReader {
  controller: Controller;
  runner: Runner;
  world: WorkerWorld;
  observe: WorkerReconnectPorts["request"];
  writerGeneration?: string;
  processes?: WorkerProcessReceipt;
}

export const restartHold = { ...pending, capacity: "hold" } as const;

function liveWorker(sample: Sample, { session, reservation }: Pick<WorkerHandle, "session" | "reservation">) {
  const live = sample.inputs.snapshot.sessions.filter(s => sameSession(s.ref, session)
    || (s.cwd === reservation.cwd && !workerHelper(s, session, reservation.cwd)));
  const [worker] = live;
  return live.length === 1 && worker && sameSession(worker.ref, session) && worker.cwd === reservation.cwd
    && worker.status !== "shell" && !worker.parent && !worker.continuation;
}

async function recoverDispatch(request: CrewRequest, authority: CrewWorkerAuthority, host: Observer) {
  const { controller, runner, world } = host;
  if (controller.delivery || host.writerGeneration !== undefined) return;
  const partial = partialRoot(controller, request.choices[0]?.assignment.path ?? "")?.worker;
  if (!partial?.session) return;
  const { reservation, session } = partial;
  const choice = request.choices[0];
  if (!choice || reservation.cwd !== choice.assignment.path || !isDeepStrictEqual(reservation.target, choice.target)) return;
  const { sharedMachineDir } = authority;
  const projectDir = controller.cwd;
  const base = crewWorkerReader(controller, request.spec, authority, world);
  const read: Read = async (nonce, verify) => {
    const fresh = await base(nonce, verify);
    if (!fresh.ok || !verify().ok) return pending;
    const marker = workerConfirmation(controller, request, fresh.value, sharedMachineDir);
    if (!marker || readEntry(marker.file) !== marker.text || !verifiedTip(fresh.value, request)
      || !liveWorker(fresh.value, { reservation, session })) return pending;
    return fresh;
  };
  const first = await withWorkspaceLease(projectDir, runner, verify => read(crypto.randomUUID(), verify));
  if (!first.ok) return;
  const expected = first.value.current;
  const records = dispatchReader(controller, confirmationFile(controller, expected), partial);
  const result = await runWorkerLifecycle({ projectDir, runner, expected, sharedMachineDir }, controller, {
    source: LOCAL_CODEX, evidence: pendingEvidence, request: host.observe,
    get dispatches() { return records(); },
  }, { kind: "recover", partial, ports: { read } });
  if (!result.ok || result.value.capacity !== "hold" || result.value.worker.state !== "owned") return;
  const handle = result.value.worker.handle;
  const saved = await recordWorkerStart(request, controller, runner, { read, sharedMachineDir }, handle);
  return saved.ok ? handle : undefined;
}

function observationTrial(handle: WorkerHandle, controller: Controller, sample: Sample): WorkerTrial | undefined {
  const execute = handle.reservation.target.kind === "execute";
  if (execute && !controller.enrolled) return {};
  if (!execute && !handle.reservation.heldPr) return;
  const proof = pinWorkerControl(controller, sample.current, handle);
  if (proof) return { proof };
}

export function prEvidence(receipt?: WorkerProcessReceipt, report?: string): WorkerReconnectPorts["evidence"] {
  return handle => ({
    processes: (signal, actions, activity) => WorkerProcessReceipt.check(receipt, handle, signal, actions, activity),
    // verifiedTip rejects claims on every read. heldPrCheck rechecks claims and publication after observation.
    closeOut: async (signal, final) => signal.aborted || !final?.trim() || (report && final !== report) ? pending : {
      ok: true, value: { handle, facts: { kind: "babysit", claimLive: false } },
    },
  });
}

export async function observeRestartedWorker(input: CrewRequest, authority: CrewWorkerAuthority, host: Observer) {
  try {
    const request = structuredClone(input);
    const { controller, runner, world, writerGeneration } = host;
    const { cwd: projectDir } = controller, { sharedMachineDir } = authority;
    const start = request.choices[0]?.assignment;
    if (!start) return restartHold;
    const original = reserved(request, controller)?.handle ?? await recoverDispatch(request, authority, host);
    if (!original) return restartHold;
    const publication = writerGeneration === undefined ? undefined :
      workerPublication(controller, original, start, writerGeneration, runner);
    if (writerGeneration !== undefined && !publication) return restartHold;
    const base = crewWorkerReader(controller, request.spec, authority, world, publication && { restart: publication });
    let trial: WorkerTrial = {};
    let verifiedHead: string | undefined;
    const read: Read = async (nonce, verify) => {
      const current = await base(nonce, verify);
      if (!current.ok || !verify().ok) return pending;
      const saved = receipt(request, controller, sharedMachineDir, current.value, publication);
      if (!saved || !isDeepStrictEqual(original, saved.handle)) return pending;
      const text = readEntry(saved.file);
      if (text !== saved.text && (publication || text !== saved.legacy)) return pending;
      if (!liveWorker(current.value, saved.handle) || !verify().ok) return pending;
      if (publication && trial.turn?.activity === "completed" && trial.turn.report) {
        const { head } = publication;
        if (!verifiedHandoff(current.value, original, start, head, gitAt(start.path, runner))) return pending;
        verifiedHead = head;
      }
      return current;
    };
    const initial = await withWorkspaceLease(projectDir, runner, verify => read(crypto.randomUUID(), verify));
    if (!initial.ok) return restartHold;
    const verified = observationTrial(original, controller, initial.value);
    if (!verified || (verified.proof && publication)) return restartHold;
    trial = verified;
    const result = await runWorkerLifecycle({ projectDir, runner, expected: initial.value.current, sharedMachineDir }, controller, {
      source: LOCAL_CODEX, evidence: original.reservation.heldPr && trial.proof ? prEvidence(host.processes) : pendingEvidence, ...decisionReader(host),
      request: (call, signal) => call.method === "thread/resume" ? Promise.resolve(pending) : host.observe(call, signal),
    }, { kind: "reconnect", handle: original, ports: { read }, trial });
    if (!result.ok || result.value.capacity !== "hold" || (trial.proof && (!trial.turn || !trial.proof.current()
      || trial.turn.newestTurn !== original.turn))) return restartHold;
    const report = trial.turn?.report && findCrewLine(trial.turn.report)?.raw;
    if (verifiedHead && report && result.value.worker.state === "owned" && result.value.kind === "attention"
      && result.value.reason === "process cleanup unverified") {
      return { ...result, turn: trial.turn, recovered: { head: verifiedHead, report } };
    }
    return { ...result, turn: trial.turn };
  } catch { return restartHold; }
}
