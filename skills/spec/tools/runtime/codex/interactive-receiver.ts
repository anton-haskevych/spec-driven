import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive, removeIfUnchanged } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import { parseJson } from "../../core/json";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { verifyDeliveryWorkspace, type DeliveryWorkspace } from "../../launch/managed";
import { inspectLaunchInstallation } from "../../launch/managed-terminal";
import { pendingInteractiveLaunches, validRoot } from "../../launch/managed-terminal-state";
import { terminalWord } from "../../launch/request";
import { sessionKey, sourceKey } from "../identity";
import { launchCodexInteractive } from "./interactive-port";
import type { CodexInstallationReader } from "./installation";
import { launchPrompt } from "./launch";
import { confirmLaunchWitness, pendingReceiver, readProofFile, recordLaunchWitness, witnessedRoot } from "./launch-witness";
import { connectPickup } from "./pickup-native";
import type { ProbeRpc } from "./probe-rpc";
import { currentCheckout, type deliverCodexTerminal, terminalConfirmation } from "./terminal-proof";

type Launch = Parameters<typeof deliverCodexTerminal>;
type Controller = Launch[3] & { workspace: DeliveryWorkspace; heldApproval?: string };
type Host = Launch[4];
type Reserved = NonNullable<ReturnType<typeof pendingReceiver>>;
const live: Host = { env: process.env, runner: systemAsyncRunner, connect: connectPickup };
const unknown = { ok: false, reason: "Preserve the pending launch. Verify the original receiver without starting another session." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const token = (value: unknown): value is string => typeof value === "string" && terminalWord(value) && value === value.trim();

function sender(deps: Controller) {
  const { source, candidate } = deps.installation;
  return digest([sessionKey(deps.workspace.own), deps.workspace.sources.map(sourceKey).sort(), sourceKey(source),
    candidate.root, candidate.version, candidate.revision, ...(deps.heldApproval ? [deps.heldApproval] : [])]);
}

function params({ attempt: { target } }: Reserved, threadId: string) {
  return { threadId, input: [
    { type: "text", text: launchPrompt(target) },
    { type: "skill", name: "spec", path: target.installation.skill },
  ] };
}

function ticket(reservation: Reserved, endpoint: string, owner: string, threadId: string, turn: string | null) {
  const { state, attempt } = reservation;
  const floor = readProofFile(join(state, "writer-floor.json"));
  if (!floor || !token(threadId) || !token(endpoint) || !token(owner) || (turn !== null && !token(turn))) return;
  const file = join(state, "launch-delivery-" + attempt.id + ".json");
  const key = digest([attempt, floor, owner, endpoint, params(reservation, threadId), turn]);
  return { file, text: JSON.stringify({ schema: 1, threadId, turn, owner, key }) };
}

function recorded(reservation: Reserved, endpoint: string, threadId: string, turn: string, owner?: string) {
  const text = readProofFile(join(reservation.state, "launch-delivery-" + reservation.attempt.id + ".json"));
  const proof = text && parseJson(text);
  if (!text || !isRecord(proof) || !token(proof.owner) || (owner !== undefined && proof.owner !== owner)
    || (proof.turn !== null && proof.turn !== turn)) return;
  const expected = ticket(reservation, endpoint, proof.owner, threadId, proof.turn);
  if (expected?.text === text) return expected;
}

export function witnessedDelivery(reservation: Reserved) {
  const witness = witnessedRoot(reservation);
  if (!witness || !validRoot(witness.root, reservation.attempt.target) || !token(witness.endpoint)) return;
  const { root, endpoint, text } = witness;
  const proof = recorded(reservation, endpoint, root.ref.id, root.firstTurn);
  if (proof) return { root, current: () => readProofFile(reservation.file) === text
    && recorded(reservation, endpoint, root.ref.id, root.firstTurn)?.text === proof.text };
}

export async function receiveInteractiveLaunch(native: Host & { cwd: string } = { ...live, cwd: process.cwd() },
  catalog?: CodexInstallationReader) {
  try {
    const cwd = realpathSync(native.cwd);
    const reservation = pendingReceiver(cwd);
    if (!reservation) return unknown;
    return await recordLaunchWitness({ ...native, catalog }, (threadId, endpoint, turn) =>
      currentCheckout(cwd, reservation.attempt.target, systemRunner) && isDeepStrictEqual(pendingReceiver(cwd), reservation)
      && !!recorded(reservation, endpoint, threadId, turn));
  } catch { return unknown; }
}

export async function reconcileInteractiveReceiver(project: string, id: string, deps: Controller, native: Host = live,
  verifiedSelection?: (digest: string) => void, catalog?: CodexInstallationReader) {
  try {
    const { workspace, endpoint } = deps;
    const state = stateDir(gitAt(project, workspace.runner));
    if (!state.ok || native.env.CODEX_HOME || deps.cancel?.aborted) return unknown;
    const records = pendingInteractiveLaunches(state.value);
    if (!records.ok) return unknown;
    const attempt = records.value.find(row => row.id === id);
    if (!attempt || attempt.observed) return unknown;
    const { target } = attempt;
    const reservation = pendingReceiver(target.cwd);
    if (!reservation || state.value !== reservation.state || !isDeepStrictEqual(attempt, reservation.attempt)) return unknown;
    const witness = witnessedRoot(reservation);
    if (!witness || witness.endpoint !== endpoint || !validRoot(witness.root, target)) return unknown;
    const { root } = witness;
    const proof = recorded(reservation, endpoint, root.ref.id, root.firstTurn, sender(deps));
    if (!proof) return unknown;
    const current = () => readProofFile(reservation.file) === witness.text &&
      recorded(reservation, endpoint, root.ref.id, root.firstTurn, sender(deps))?.text === proof.text;
    const delivery = { target, endpoint, root, params: params(reservation, root.ref.id) };
    const confirm = terminalConfirmation(project, deps, native)(id, delivery, current);
    const observed = await confirmLaunchWitness({ kind: "acknowledged", id, target, confirm }, { ...native, catalog });
    if (!observed.ok || observed.value.kind !== "observed") return unknown;
    const registered = parseJson(witness.text);
    if (isRecord(registered)) verifiedSelection?.(digest(registered.session));
    removeIfUnchanged(proof.file, proof.text);
    return { ok: true, value: { ...observed.value, id, target } } as const;
  } catch { return unknown; }
}

async function sendRecordedTurn(rpc: ProbeRpc, reservation: Reserved, binding: { endpoint: string; owner: string; threadId: string }) {
  const { endpoint, owner, threadId } = binding;
  const args = params(reservation, threadId);
  const sent = ticket(reservation, endpoint, owner, threadId, null);
  if (!sent || !createExclusive(sent.file, sent.text, crypto.randomUUID())) return unknown;
  const result = await rpc.request("turn/start", args);
  if (!result.ok) return result;
  const turn = isRecord(result.value) && (!("threadId" in result.value) || result.value.threadId === threadId)
    && result.value.turn;
  const ack = isRecord(turn) && token(turn.id) && turn.status === "inProgress"
    && ticket(reservation, endpoint, owner, threadId, turn.id);
  if (!ack || !isDeepStrictEqual(reservation, pendingReceiver(reservation.attempt.target.cwd))
    || ticket(reservation, endpoint, owner, threadId, null)?.text !== sent.text
    || !changeIfUnchanged(sent.file, sent.text, ack.text)) {
    removeIfUnchanged(sent.file, sent.text);
    return unknown;
  }
  return result;
}

export async function launchRecordedInteractive(
  project: string, request: Launch[1], assignment: Launch[2], deps: Controller, native: Host = live,
) {
  const { endpoint, workspace } = deps;
  const verifyReceiver = request.args[0] === "execute" || request.args[0] === "babysit";
  const owner = sender(deps);
  const expected = structuredClone(assignment);
  let checkedThread: string | undefined;
  let attempted = false;
  try {
    return await launchCodexInteractive(project, request, assignment, deps, {
      ...native,
      async connect(path) {
        if (path !== endpoint) return unknown;
        const connected = await native.connect(path);
        if (!connected.ok) return connected;
        const rpc = connected.value;
        return { ok: true, value: {
          close: () => rpc.close(),
          async request(method, args) {
            const { threadId } = args;
            if (verifyReceiver && method === "thread/read") {
              const reply = await rpc.request(method, args);
              // Finish asynchronous checks before the port rechecks the lease, writer and checkout.
              if (!reply.ok || !token(threadId) || !await verifyDeliveryWorkspace(project, expected.path,
                { source: LOCAL_CODEX, id: threadId }, workspace)) return unknown;
              checkedThread = threadId;
              return reply;
            }
            if (method !== "turn/start") return rpc.request(method, args);
            if (attempted || !token(threadId) || deps.endpoint !== endpoint || sender(deps) !== owner) return unknown;
            attempted = true;
            const reservation = pendingReceiver(expected.path);
            if (!reservation || reservation.attempt.target.branch !== expected.branch
              || reservation.attempt.target.commit !== expected.head || !isDeepStrictEqual(args, params(reservation, threadId))) return unknown;
            if (verifyReceiver && (threadId !== checkedThread || deps.workspace !== workspace
              || !inspectLaunchInstallation(deps.installation).ok)) return unknown;
            return sendRecordedTurn(rpc, reservation, { endpoint, owner, threadId });
          },
        } };
      },
    });
  } catch { return { ...unknown, kind: "outcome-unknown" } as const; }
}

export async function launchInteractiveReceiver(
  project: string, request: Launch[1], assignment: Launch[2], deps: Controller, native: Host = live,
) {
  const reply = await launchRecordedInteractive(project, request, assignment, deps, native);
  const pending = { ...unknown, kind: "pending", acknowledged: reply.ok } as const;
  if (!reply.ok && !("id" in reply)) return "kind" in reply ? pending : reply;
  const id = reply.ok ? reply.value.id : reply.id;
  if (!token(id)) return pending;
  const receipt = await reconcileInteractiveReceiver(project, id, deps, native);
  return receipt.ok ? receipt : { ...pending, id };
}
