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
