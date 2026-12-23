import { parseJson } from "../../core/json";
import { terminalWord } from "../../launch/request";
import { sessionKey } from "../identity";
import { isDeepStrictEqual } from "node:util";
import type { ClaimCaller, Reservation } from "../../claims/managed-owner";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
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

export function entryBinding(cwd: string, op: EntryOperation, { own, holder }: ClaimCaller, text: string): string {
  return digest({ cwd, op, own, holder, text });
}

function proof(file: string, receipt: EntryReceipt): Intent {
  const { nonce, claim, pickup, registration } = receipt;
  const board = registration.kind === "registered" ? registration.sha : registration.reason;
  return { file: successFile(file), text: JSON.stringify({ schema: 2, digest: digest(receipt), nonce, claim, pickup, board }) };
}

export function editProof(
  cwd: string, op: EntryOperation, receipt: EntryReceipt, deps: ClaimCaller, direct?: Execution,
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

interface InstalledTurn {
  caller: ClaimCaller;
  cwd: string;
  common: string;
  generation: string;
  target: PickupTarget;
  roots: { claude: string; codex: string };
  revision: string;
}

function receiptKey({ schema, nonce, binding, claim, pickup, registration }: EntryReceipt) {
  const board = registration.kind === "registered" ? registration.sha : registration.reason;
  return JSON.stringify([schema, nonce, binding, claim, pickup, registration.kind, board]);
}

function installedMarker(scope: InstalledTurn, file: string, turn: string, receipt: EntryReceipt) {
  const { caller: { own, holder }, cwd, common, generation, target, roots, revision } = scope;
  const intent = readEntry(file);
  const success = readEntry(successFile(file));
  const saved = parseJson(intent ?? "");
  if (!success || !isRecord(saved) || saved.schema !== 1 || saved.stage !== "claim" || saved.cwd !== cwd
    || saved.generation !== generation || !isDeepStrictEqual(saved.own, own) || !isDeepStrictEqual(saved.holder, holder)
    || !isDeepStrictEqual(saved.target, target)) return;
  // The two nulls keep the digest equal to the one older sessions saved.
  const binding = JSON.stringify(["ready", turn, receiptKey(receipt), null, cwd, sessionKey(own), common, holder.host, holder.user,
    generation, target.spec, target.phase, target.head, target.branch, target.defaultBranch, target.docs, target.fresh,
    roots.codex, roots.claude, revision, null, intent, success]);
  return JSON.stringify({ schema: 1, stage: "ready", turn, digest: Bun.CryptoHasher.hash("sha256", binding, "hex") });
}

export function installedTurn(scope: InstalledTurn, file: string, receipt: EntryReceipt): string | undefined {
  const text = readEntry(file + ".installed");
  const saved = parseJson(text ?? "");
  if (!isRecord(saved)) return;
  const { turn } = saved;
  if (typeof turn !== "string" || turn.length > 512 || turn.trim() !== turn || !terminalWord(turn)) return;
  return installedMarker(scope, file, turn, receipt) === text ? turn : undefined;
}
