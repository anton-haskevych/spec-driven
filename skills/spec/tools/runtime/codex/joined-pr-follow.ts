import { join } from "node:path";
import { stateDirIn } from "../../core/git";
import { GENERATION } from "../writer-contract";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { authorizedPrMerge, heldPrCheck } from "../../crew/held-pr-close-out";
import type { ManagedTickContext } from "../../crew/managed-tick";
import type { ManagedChoice, ManagedPlacements } from "../../crew/managed-world-offers";
import { prBlock, reviewHold } from "../../crew/pr-progress";
import { workerAuthority } from "../../crew/worker-authority";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { prBranch } from "../../plan/docs/pr-doc";
import { sameSession } from "../identity";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { confirmationFile, valid } from "./crew-confirmation";
import type { CrewEntryPorts, CrewRequest } from "./crew-entry-control";
import type { Sample } from "./crew-entry-selection";
import { workerConnection } from "./crew-worker-host";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import { recordJoinedClose, stageJoinedClose } from "./joined-close";
import type { joinedController } from "./joined-controller";
import type { JoinedCrewPorts } from "./joined-crew";
import { readEntry } from "./managed-entry-intent";
import { pinWorkerControl, type ControlProof } from "./worker-dispatch";
import { runWorkerLifecycle } from "./worker-lifecycle";
import { observeWorker } from "./worker-observe";
import { quietWorker } from "./worker-publication";
import { qualifiedSend, type WorkerTrial } from "./worker-reconnect";
import { prEvidence } from "./worker-restart";
import type { WorkerTrialConnection } from "./worker-trial";

type Attempt = { handle: WorkerHandle; branch: string; url: string };
export interface PrSimulation {
  merge(request: Attempt, signal: AbortSignal): Promise<void>;
  read(): {
    receipt?: Attempt & { method: "merge" | "squash"; mergeCommit: string };
    deployment?: ManagedPlacements["checkouts"][number]["deployment"];
  };
}

interface Pass {
  sitter: WorkerHandle;
  ctx: ManagedTickContext;
  board: WorkerWorld["board"];
  inputs: RuntimeBoardInputs;
}

interface Binding {
  host: NonNullable<Awaited<ReturnType<typeof joinedController>>>;
  request: CrewRequest;
  authority: CrewWorkerAuthority;
  ports: JoinedCrewPorts;
}

interface Follow extends Binding {
  proof: ControlProof;
  marker: string;
  ctx: ManagedTickContext;
  attempt: Attempt;
  connection: WorkerTrialConnection;
}

const report = (handle: WorkerHandle, reason: string) => ({ ok: true as const,
  value: handle.reservation.target.spec + " PR #" + handle.reservation.heldPr!.number
    + " · slot " + handle.reservation.slot + " held · " + reason });

function original(pass: Pass, binding: Binding) {
  const { sitter: handle, ctx, inputs } = pass;
  const { controller } = binding.host;
  const { reservation: { target, heldPr: pin, cwd } } = handle;
  const proof = pinWorkerControl(controller, ctx.expected, handle);
  const marker = confirmationFile(controller, ctx.expected);
  const saved = parseJson(readEntry(marker) ?? "");
  if (!proof || !pin?.baseHead || !isRecord(saved) || saved.schema !== 2 || !isRecord(saved.approvedPr)
    || typeof saved.approvedPr.url !== "string" || !saved.approvedPr.url || saved.approvedPr.number !== pin.number
    || saved.approvedPr.headRefOid !== pin.head || saved.approvedPr.baseRefOid !== pin.baseHead
    || pin.origin !== controller.originUrl || (pin.auto && binding.request.mode)) return;
  const branch = prBranch(target.spec, target.id);
  const base = { url: pin.origin, branch: pin.base, head: pin.baseHead };
  if (!isDeepStrictEqual(saved.base, base) || saved.approvedPr.headRefName !== branch) return;
  const choice: ManagedChoice = { target, host: "codex", number: pin.number, hold: !pin.auto,
    owner: inputs.plans.joined(target.spec)?.spec.owner ?? null, assignment: { path: cwd, branch, head: pin.head, base } };
  return { attempt: { handle, branch, url: saved.approvedPr.url }, choice, proof, marker };
}

export async function followPr(pass: Pass, binding: Binding): Promise<Result<string>> {
  const { sitter, ctx, board, inputs } = pass;
  const { host, ports } = binding;
  const start = original(pass, binding);
  if (!start) return pending;
  const blocked = prBlock(inputs, sitter);
  if (blocked) return report(sitter, blocked);
  if (!ports.simulation || !ports.shutdown || !quietWorker(sitter)) return report(sitter, "awaiting independent close evidence");
  const { choice } = start;
  const request = { ...binding.request, choices: [choice] };
  const connect = workerConnection({ ...host, choice, request, pr: ports.pr, runner: ctx.runner, observing: true,
    executionShipInBrief: true, readers: { read: board } });
  const opened = await connect();
  if (!opened.ok) return pending;
  try {
    const flow = { ...binding, ...start, ctx, connection: opened.value };
    const read = verifiedReader(flow);
    const result = await advance(flow, read);
    if (!result.ok || typeof result.value === "string") return result.ok ? report(sitter, String(result.value)) : result;
    return await archive(flow, read, result.value.head);
  } finally { opened.value.close(); }
}

function currentTrial({ ports, host, proof }: Follow) {
  const { common, originUrl } = host.controller;
  const generation = ports.shutdown?.writerGeneration;
  const floor = parseJson(readEntry(stateDirIn(common, "writer-floor.json")) ?? "");
  return process.env.GIT_ALLOW_PROTOCOL === "file" && !!generation && GENERATION.test(generation)
    && isRecord(floor) && floor.generation === generation && floor.originKey === host.controller.origin
    && readEntry(join(originUrl, "spec-driven-worker-trial")) === generation && proof.current() && quietWorker(proof.handle);
}

function verifiedReader(flow: Follow): CrewEntryPorts["read"] {
  const { host: { controller }, ctx, proof, attempt, connection, authority, ports, marker } = flow;
  const { handle } = attempt;
  const pin = handle.reservation.heldPr!;
  const base = crewWorkerReader(controller, ctx.expected.spec, authority, connection.world);
  return async (nonce, verify) => {
    const fresh = await base(nonce, verify);
    if (!fresh.ok || !valid(fresh.value, controller, ctx.expected.spec) || !currentTrial(flow)) return pending;
    const sample = fresh.value;
    const { registry, inputs } = sample;
    const tree = sample.checkouts[0];
    const pr = tree?.pr;
    if (!pr || pr.url !== attempt.url || !tree.clean || registry?.tip !== proof.tip
      || !inputs.snapshot.sessions.some(row => sameSession(row.ref, handle.session) && row.cwd === handle.reservation.cwd && row.status === "idle")
      || inputs.sessionDocs.some(doc => sameSession(doc.ref, handle.session))
      || inputs.documents.length || inputs.remoteDocuments?.length !== 0 || inputs.claimedWorktreePaths.size) return pending;
    const observed = ports.simulation!.read();
    if (pr.state === "MERGED") {
      if (!pin.auto || !pr.mergeCommit || readEntry(marker + ".merge") !== JSON.stringify(attempt)
        || !isDeepStrictEqual(observed.receipt, { ...attempt, method: pin.auto, mergeCommit: pr.mergeCommit })) return pending;
      tree.pr = { ...pr, mergeMethod: pin.auto };
      tree.deployment = observed.deployment;
    } else if (observed.receipt || observed.deployment) return pending;
    if (!await controller.current() || !currentTrial(flow) || !verify().ok) return pending;
    return fresh;
  };
}

async function completed(flow: Follow) {
  const { proof, connection, ports, host: { controller } } = flow;
  const { handle, record } = proof;
  const { session, reservation } = handle;
  const assignment = qualifiedSend({ state: "outcome-unknown", reservation, session }, [record], controller.installation);
  if (!assignment) return false;
  const result = await observeWorker(handle, { handle, assignment, ...prEvidence(ports.shutdown?.processes)(handle),
    read: connection.observe }, AbortSignal.timeout(5000), true);
  const pin = reservation.heldPr!;
  return result.ok && result.value.newestTurn === handle.turn && !result.value.attention
    && result.value.completion?.text === "PR #" + pin.number + " checked at " + pin.head;
}

function advance(flow: Follow, read: CrewEntryPorts["read"]) {
  const { ctx, proof, attempt, marker, ports } = flow;
  const { handle } = attempt;
  const pin = handle.reservation.heldPr!;
  const wait = (value: string) => ({ ok: true as const, value });
  return withWorkspaceLease<string | { head: string }>(ctx.projectDir, ctx.runner, async verify => {
    let sample: Sample | undefined;
    const refresh = workerAuthority(ctx.expected, read, seen => {
      sample = seen;
      return { ok: true, value: true };
    });
    const handoff = await completed(flow);
    const current = await refresh(verify);
    if (!current.ok || !sample) return wait("reconcile PR, head, checks and ownership");
    const reason = reviewHold(sample, handle);
    if (reason) return wait(reason);
    const pr = sample.checkouts[0]!.pr!;
    if (!handoff || !verify().ok || !currentTrial(flow)) return wait("awaiting verified worker handoff");
    if (!pin.auto || pr.state === "MERGED") {
      const verdict = heldPrCheck(sample, ctx.runner)(handle);
      if (verdict?.kind === "waiting" && "deployment" in verdict) return wait("waiting for deploy " + verdict.deployment);
      if (verdict?.kind !== "ok") return wait("reconcile review and resulting branch");
      return { ok: true, value: { head: pr.mergeCommit ?? pin.head } };
    }
    if (!authorizedPrMerge(sample, handle, ctx.runner)) return wait("review or checks not ready");
    const file = marker + ".merge";
    const text = JSON.stringify(attempt);
    if (!verify().ok || !currentTrial(flow)
      || !createExclusive(file, text, crypto.randomUUID()) || readEntry(file) !== text || !verify().ok || !currentTrial(flow))
      return wait("reconcile merge attempt");
    try { await recordMerge(ports.simulation!, attempt); }
    catch { return wait("reconcile merge attempt"); }
    return wait("reconcile resulting branch");
  });
}

async function recordMerge(simulation: PrSimulation, attempt: Attempt) {
  const signal = AbortSignal.timeout(5000);
  const expired = Promise.withResolvers<void>();
  const timeout = () => expired.resolve();
  signal.addEventListener("abort", timeout, { once: true });
  try { await Promise.race([simulation.merge(structuredClone(attempt), signal), expired.promise]); }
  finally { signal.removeEventListener("abort", timeout); }
}

async function archive(flow: Follow, read: CrewEntryPorts["read"], head: string) {
  const { ctx, host: { controller }, proof, marker, ports, connection } = flow;
  const { handle } = proof;
  const shutdown = ports.shutdown!;
  const pin = handle.reservation.heldPr!;
  const trial: WorkerTrial = { proof, archive: (request, signal) => currentTrial(flow) ? shutdown.archive(request, signal) : Promise.resolve(pending),
    beforeRemoval: row => stageJoinedClose(marker, row, head, trial.receipt) };
  const guarded: CrewEntryPorts["read"] = async (...args) => {
    const current = await read(...args);
    if (!current.ok || reviewHold(current.value, handle)) return pending;
    const pr = current.value.checkouts[0]?.pr;
    return pr && (pr.mergeCommit ?? pr.headRefOid) === head ? current : pending;
  };
  const result = await runWorkerLifecycle(ctx, controller, {
    source: LOCAL_CODEX, request: connection.observe, evidence: prEvidence(shutdown.processes, "PR #" + pin.number + " checked at " + pin.head),
  }, { kind: "reconnect", handle, ports: { read: guarded }, trial });
  if (!result.ok || result.value.kind !== "closed" || !recordJoinedClose(marker, handle, head, trial.receipt)) return pending;
  return { ok: true as const, value: handle.reservation.target.spec + " PR #" + handle.reservation.heldPr!.number
    + (handle.reservation.heldPr!.auto ? " closed " : " held for review at ") + head };
}
