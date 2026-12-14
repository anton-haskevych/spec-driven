import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive, removeIfUnchanged } from "../../claims/atomic-file";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { InteractiveTarget } from "../../launch/interactive";
import { pendingInteractiveLaunches } from "../../launch/managed-terminal-state";
import { launchTitle } from "../../launch/title";
import { sameSource } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { captureActiveCodex } from "./active-capture";
import type { CodexInstallationReader } from "./installation";
import { launchPrompt } from "./launch";
import { connectPickup } from "./pickup-native";
import { localDaemon } from "./probe";
import { matchesMessage, type deliverCodexTerminal, type TerminalProofReads } from "./terminal-proof";
import type { WriterSelectionSession } from "./writer-selection";

type Acknowledgement = Extract<Awaited<ReturnType<typeof deliverCodexTerminal>>, { ok: true }>["value"];
type Native = { runner: AsyncRunner; connect: typeof connectPickup; catalog?: CodexInstallationReader };
const unknown = { ok: false, reason: "Cannot verify the receiving Codex bootstrap. Preserve the pending launch." } as const;

export function pendingReceiver(cwd: string) {
  const git = gitAt(cwd, systemRunner);
  const state = stateDir(git);
  if (!state.ok) return;
  const launches = pendingInteractiveLaunches(state.value);
  if (!launches.ok) return;
  const matches = launches.value.filter(row => row.target.cwd === cwd);
  const [attempt] = matches;
  if (!attempt || attempt.observed || matches.length !== 1 || !sameSource(attempt.target.installation.source, LOCAL_CODEX)) return;
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!branch.ok || !head.ok || branch.value !== "refs/heads/" + attempt.target.branch || head.value !== attempt.target.commit) return;
  return { attempt, state: state.value, file: join(state.value, "launch-witness-" + attempt.id + ".json") };
}

export function readProofFile(file: string) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1 || info.size > 64_000 || (process.getuid && info.uid !== process.getuid())) return;
  return readFileSync(file, "utf8");
}

function firstRequest(value: unknown, target: InteractiveTarget, expected?: { turnId: string; messageId: string }) {
  const thread = isRecord(value) && value.thread;
  if (!isRecord(thread) || thread.ephemeral !== false || thread.name !== launchTitle(target.spec, target.mode, target.phase)
    || !Array.isArray(thread.turns) || thread.turns.length !== 1) return false;
  const [turn] = thread.turns;
  if (!isRecord(turn) || !Array.isArray(turn.items) || turn.status !== "inProgress") return false;
  const [item, ...rest] = turn.items;
  return isRecord(item) && item.type === "userMessage"
    && (!expected || (turn.id === expected.turnId && item.id === expected.messageId))
    && !rest.some(row => !isRecord(row) || row.type === "userMessage" || row.id === item.id)
    && matchesMessage(item.content, [
    { type: "text", text: launchPrompt(target) }, { type: "skill", name: "spec", path: target.installation.skill },
  ]);
}

export async function recordLaunchWitness(native: Native & { cwd: string; env: Env } = {
  cwd: process.cwd(), env: process.env, runner: systemAsyncRunner, connect: connectPickup,
}, accepts?: (threadId: string, endpoint: string, turn: string) => boolean): Promise<Result<true>> {
  try {
    const cwd = realpathSync(native.cwd);
    const reservation = pendingReceiver(cwd);
    const own = resolveIdentity({ env: native.env, sources: [LOCAL_CODEX] });
    if (!reservation || !own.ok || native.env.CODEX_HOME) return unknown;
    const { attempt, file } = reservation;
    const { skill, revision, root, version } = attempt.target.installation;
    if (root !== realpathSync(join(import.meta.dir, "../../../../.."))) return unknown;
    const daemon = await localDaemon(native.runner);
    if (!daemon.ok) return unknown;
    const endpoint = daemon.value.socketPath;
    const captured = await captureActiveCodex({ cwd, expectedOwn: own.value, executionPath: skill, revision }, undefined, {
      env: native.env, runner: native.runner, catalog: native.catalog, async connect(path) {
        if (path !== endpoint) return unknown;
        const connected = await native.connect(path);
        if (!connected.ok) return unknown;
        const rpc = connected.value;
        return { ok: true, value: {
          close: () => rpc.close(),
          async request(method, params) {
            const response = await rpc.request(method, params);
            if (method === "thread/read" && response.ok && !firstRequest(response.value, attempt.target)) return unknown;
            return response;
          },
        } };
      },
    });
    if (!captured.ok) return unknown;
    const live = await captured.value.refresh();
    if (!live.ok || !isDeepStrictEqual(reservation, pendingReceiver(cwd))
      || (accepts && !accepts(own.value.id, endpoint, captured.value.selectionId))) return unknown;
    const receipt = live.value.receipts[0];
    if (!receipt || !("observed" in receipt) || !isDeepStrictEqual(receipt.assetsAtLoad, { root, version, revision })) return unknown;
    const text = JSON.stringify({ attempt, endpoint, session: live.value });
    if (!createExclusive(file, text, crypto.randomUUID()) && readProofFile(file) !== text) return unknown;
    return { ok: true, value: true };
  } catch { return unknown; }
}

function observedSession(raw: unknown): raw is WriterSelectionSession {
  if (!isRecord(raw) || !isRecord(raw.ref) || !isRecord(raw.ref.source) || !isRecord(raw.active)
    || !Array.isArray(raw.receipts) || raw.receipts.length !== 1) return false;
  const [receipt] = raw.receipts;
  return isRecord(receipt) && receipt.kind === "codex-skill" && isRecord(receipt.observed)
    && !("params" in receipt || "result" in receipt) && raw.active.kind === "codex-skill"
    && isDeepStrictEqual(raw.ref, receipt.ref) && raw.cwd === receipt.cwd;
}

export function witnessedRoot(reservation: NonNullable<ReturnType<typeof pendingReceiver>>) {
  const text = readProofFile(reservation.file);
  const proof = text && parseJson(text);
  if (!text || !isRecord(proof) || !isDeepStrictEqual(reservation.attempt, proof.attempt) || !observedSession(proof.session)) return;
  const [receipt] = proof.session.receipts;
  if (!receipt || !("observed" in receipt) || proof.session.cwd !== reservation.attempt.target.cwd) return;
  return { text, endpoint: proof.endpoint, root: { ref: proof.session.ref, firstTurn: receipt.observed.turnId } };
}

export async function confirmLaunchWitness(ack: Acknowledgement, native: Native = {
  runner: systemAsyncRunner, connect: connectPickup,
}): ReturnType<Acknowledgement["confirm"]> {
  try {
    const { cwd } = ack.target;
    const reservation = pendingReceiver(cwd);
    if (process.env.CODEX_HOME || !reservation || reservation.attempt.id !== ack.id
      || !isDeepStrictEqual(reservation.attempt.target, ack.target)) return unknown;
    const { file, attempt } = reservation;
    const text = readProofFile(file);
    const proof = text && parseJson(text);
    if (!text || !isRecord(proof) || !isDeepStrictEqual(attempt, proof.attempt) || !observedSession(proof.session)) return unknown;
    const { session, endpoint } = proof;
    const [receipt] = session.receipts;
    if (!receipt || !("observed" in receipt)) return unknown;
    const daemon = await localDaemon(native.runner);
    if (!daemon.ok || endpoint !== daemon.value.socketPath || session.cwd !== cwd || !sameSource(session.ref.source, LOCAL_CODEX)) return unknown;
    const connected = await native.connect(endpoint);
    if (!connected.ok) return unknown;
    const rpc = connected.value;
    const current = (signal: AbortSignal) => !signal.aborted && !process.env.CODEX_HOME && readProofFile(file) === text;
    const reads: TerminalProofReads = {
      source: { ...LOCAL_CODEX },
      get endpoint() { return readProofFile(file) === text ? endpoint : ""; },
      async request({ method, ...params }, signal) {
        if (!current(signal) || !["thread/read", "thread/turns/list", "thread/items/list", "plugin/installed", "skills/list"].includes(method))
          return unknown;
        if ("threadId" in params ? params.threadId !== session.ref.id : !isDeepStrictEqual(params.cwds, [cwd])) return unknown;
        if (native.catalog && (method === "plugin/installed" || method === "skills/list")) {
          const query: Parameters<CodexInstallationReader["request"]>[1] = {
            cwds: [cwd], ...(method === "skills/list" && { forceReload: true }),
          };
          if (!sameSource(native.catalog.source, LOCAL_CODEX) || !isDeepStrictEqual(params, query)) return unknown;
          const result = await native.catalog.request(method, query, signal);
          return current(signal) ? result : unknown;
        }
        const response = await rpc.request(method, method === "thread/read" ? { ...params, includeTurns: true } : params);
        if (method === "thread/read" && response.ok && !firstRequest(response.value, attempt.target, receipt.observed)) return unknown;
        return current(signal) ? response : unknown;
      },
      async read(dir, source, signal) {
        if (dir !== cwd || !sameSource(source, LOCAL_CODEX) || !current(signal)) return unknown;
        const fresh = await localDaemon(native.runner);
        if (!fresh.ok || !isDeepStrictEqual(daemon.value, fresh.value) || !current(signal)) return unknown;
        return { ok: true, value: { source, cwd, state: "complete", sessions: [structuredClone(session)] } };
      },
    };
    try {
      const result = await ack.confirm(reads);
      if (result.ok && result.value.kind === "observed") removeIfUnchanged(file, text);
      return result;
    } finally { rpc.close(); }
  } catch { return unknown; }
}
