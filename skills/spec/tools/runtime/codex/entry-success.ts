import { parseJson } from "../../core/json";
import { terminalWord } from "../../launch/request";
import { sessionKey } from "../identity";
import type { InstalledCycleRequest } from "./installed-cycle";
import type { Holder } from "../../claims/remote-payload";
import type { WriterPair } from "./writer-pair";
import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import type { Registration } from "../managed-edit-checks";
import { entryFile, pendingIntent, readEntry, successFile, type EntryOperation, type Intent } from "./managed-entry-intent";

export interface EntryReceipt {
  schema: 1;
  nonce: string;
  binding: string;
  claim: string;
  pickup: string;
  registration: Registration;
}

type Actor = Pick<OwnershipDeps, "own" | "holder" | "runner">;
interface Execution {
  expected: Reservation;
  intent: Intent;
  registration: Registration;
  pointer: string;
  entry: string;
  note?: string;
}

function digest(value: unknown): string {
  const text = JSON.stringify(value, (_, field: unknown) =>
    isRecord(field) ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : field);
  return Bun.CryptoHasher.hash("sha256", text, "hex");
}

export function entryBinding(cwd: string, op: EntryOperation, { own, holder }: Actor, text: string): string {
  return digest({ cwd, op, own, holder, text });
}

function proof(file: string, receipt: EntryReceipt): Intent {
  const { nonce, claim, pickup, registration } = receipt;
  const board = registration.kind === "registered" ? registration.sha : registration.reason;
  return { file: successFile(file), text: JSON.stringify({ schema: 2, digest: digest(receipt), nonce, claim, pickup, board }) };
}

export function successEvidence(cwd: string, op: EntryOperation, execution: Execution, deps: Actor) {
  const { intent, expected, registration, pointer, entry, note } = execution;
  const receipt: EntryReceipt = {
    schema: 1, nonce: crypto.randomUUID(), binding: entryBinding(cwd, op, deps, intent.text),
    claim: digest(expected), pickup: digest({ pointer, entry, note }), registration,
  };
  return { receipt, local: proof(intent.file, receipt) };
}

export function editProof(
  cwd: string, op: EntryOperation, receipt: EntryReceipt, deps: Actor, direct?: Execution,
) {
  const file = entryFile(gitAt(cwd, deps.runner), deps.own, op.target);
  if (!file.ok || receipt.schema !== 1) return;
  const text = readEntry(file.value);
  if (!text || entryBinding(cwd, op, deps, text) !== receipt.binding) return;
  const intent = { file: file.value, text };
  const local = proof(file.value, receipt);
  const legacy = JSON.stringify({ schema: 1, digest: digest(receipt) });
  if (readEntry(local.file) === legacy) local.text = legacy;
  const matchesClaim = (expected: Reservation) => digest(expected) === receipt.claim;
  const matchesPickup = (pointer: string, entry: string, note?: string) => digest({ pointer, entry, note }) === receipt.pickup;
  if (direct && (!isDeepStrictEqual(direct.intent, intent) || !isDeepStrictEqual(direct.registration, receipt.registration)
    || !matchesClaim(direct.expected) || !matchesPickup(direct.pointer, direct.entry, direct.note))) return;
  return {
    registration: receipt.registration, matchesClaim, matchesPickup,
    current: () => pendingIntent(intent) && pendingIntent(local) && entryBinding(cwd, op, deps, text) === receipt.binding,
  };
}

type ReceiptScope = {
  selection: WriterPair & { selectionId: string };
  common: string;
  holder: Holder;
  request: InstalledCycleRequest |
  (Pick<InstalledCycleRequest, "generation" | "target"> & { action: "update" | "handoff" | "feedback"; receipt: EntryReceipt }) };
type Stage = "orientation" | "sync" | "ready";

export function turnToken(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && value.trim() === value && terminalWord(value);
}

export function receiptKey({ schema, nonce, binding, claim, pickup, registration }: EntryReceipt) {
  const board = registration.kind === "registered" ? registration.sha : registration.reason;
  return JSON.stringify([schema, nonce, binding, claim, pickup, registration.kind, board]);
}

export function syncKey({ binding, digest }: { binding: string; digest: string }) {
  return JSON.stringify([binding, digest]);
}

export function entryMarker(scope: ReceiptScope, file: string, turn: string, stage: Stage, key: string, retain = true) {
  const { cwd, runtime, own, codexRoot, claudeRoot, revision, selectionId } = scope.selection;
  const { generation, target } = scope.request;
  const intent = readEntry(file);
  const saved = parseJson(intent ?? "");
  const success = readEntry(successFile(file));
  if (!isRecord(saved) || saved.schema !== 1 || saved.cwd !== cwd || saved.generation !== generation
    || !isDeepStrictEqual(saved.own, own) || !isDeepStrictEqual(saved.holder, scope.holder)
    || !isDeepStrictEqual(saved.target, target)) return;
  if (stage === "ready") {
    if (saved.stage !== "claim" || !success) return;
  } else if (saved.stage !== "orientation" || success !== undefined
    || saved.orientationTurn !== (runtime === "codex" ? turn : undefined)) return;
  const args = stage !== "ready" && "args" in scope.request ? scope.request.args : undefined;
  const invocation = runtime === "codex" ? args?.filter(arg => arg !== "--confirmed") : args;
  const binding = JSON.stringify([stage, turn, key, invocation, cwd, sessionKey(own), scope.common, scope.holder.host, scope.holder.user,
    generation, target.spec, target.phase, target.head, target.branch, target.defaultBranch, target.docs, target.fresh,
    codexRoot, claudeRoot, revision, runtime === "claude" ? selectionId : undefined, intent, success]);
  const continuation = retain && stage !== "ready" ? key : undefined;
  return JSON.stringify({ schema: 1, stage, turn, digest: Bun.CryptoHasher.hash("sha256", binding, "hex"), continuation });
}

export function previousTurn(scope: ReceiptScope, file: string, text?: string) {
  const { request } = scope;
  if (text === undefined && (request.action === "resume" || request.action === "execute")) return;
  const saved = parseJson(text ?? "");
  if (!isRecord(saved) || saved.schema !== 1 || !turnToken(saved.turn)) return false;
  if (request.action === "execute") return false;
  if (request.action === "resume") {
    const { stage, turn, digest, continuation } = saved;
    if ((stage !== "orientation" && stage !== "sync") || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)
      || (continuation !== undefined && !turnToken(continuation))
      || JSON.stringify({ schema: 1, stage, turn, digest, continuation }) !== text) return false;
    return;
  }
  const key = request.action === "sync" ? syncKey(request.syncReceipt) : request.action === "confirm" ? request.orientation
    : request.receipt && receiptKey(request.receipt);
  const stage = request.action === "sync" ? "sync" : request.action === "confirm" ? "orientation" : "ready";
  if (!key || entryMarker(scope, file, saved.turn, stage, key, saved.continuation !== undefined) !== text) return false;
  return saved.turn;
}
