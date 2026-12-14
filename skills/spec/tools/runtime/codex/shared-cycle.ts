import { isDeepStrictEqual } from "node:util";
import { validHolder } from "../../claims/managed-owner";
import { validClaimSha } from "../../claims/remote-documents";
import type { PickupConfirmation } from "../../commands/managed-pickup";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { selectClaudeEntry } from "../claude/managed-entry";
import { fileHandoffNote } from "../managed-edit";
import type { SessionRef } from "../sessions";
import type { EntryReceipt } from "./entry-success";
import { managedReaders } from "./managed";
import { runManagedEdit } from "./managed-edit";
import { runManagedEntry, type ManagedEntryRequest } from "./managed-entry";
import { entryFile, readEntry, validOperation, type EntryOperation } from "./managed-entry-intent";
import { selectCodexSharedRequest } from "./shared-request";
import { runSyncEntry, syncEvidence, type SyncEvidence } from "./sync-entry";

type Start = ManagedEntryRequest & { expectedOwn: SessionRef };
type SyncReceipt = { binding: string; digest: string };
export type SharedCycleRequest = Omit<Start, "operation"> & Pick<EntryOperation, "shared" | "generation" | "target">
  & { args: readonly string[] } & (
    | { action: "resume" | "execute"; confirmed?: never; orientation?: never; receipt?: never; note?: never; syncReceipt?: never }
    | { action: "confirm"; confirmed: true; orientation: string; receipt?: never; note?: never; syncReceipt?: never }
    | { action: "sync"; confirmed: true; syncReceipt: SyncReceipt; orientation?: never; receipt?: never; note?: never }
    | { action: "file-note"; receipt: EntryReceipt; note: string; confirmed?: never; orientation?: never; syncReceipt?: never }
  );

export interface SharedCycleDeps {
  runner: Runner;
  codex: typeof selectCodexSharedRequest;
  claude: typeof selectClaudeEntry;
  enter: typeof runManagedEntry;
  edit: typeof runManagedEdit;
  sync: typeof runSyncEntry;
}

type Outcome =
  | { kind: "orientation"; pack: string; orientation?: string; syncReceipt?: SyncReceipt }
  | { kind: "reorient"; target: EntryOperation["target"] }
  | { kind: "ready"; pack: string; receipt: EntryReceipt }
  | { kind: "local-note" };

const invalid = { ok: false, reason: "verify the installed pair, native caller and exact shared phase request" } as const;
const repeat = { ok: false, reason: "repeat orientation and confirm the same phase separately" } as const;
const uncertain = { ok: false, reason: "reconcile ownership, registration and pending changes before continuing" } as const;
const claimed = { ok: false, reason: "claim taken, preserve it and reconcile registration and entry before editing" } as const;
const interrupted = { ok: false, reason: "preserve the local note and reconcile the held phase before another edit" } as const;

function orientationKey(pin: unknown, turn?: string): string {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([pin, turn]), "hex");
}

function receiptFor(input: SharedCycleRequest, { syncPin, digest }: SyncEvidence, turn?: string): SyncReceipt {
  const { runtime, codexRoot, claudeRoot, revision, generation, args } = input;
  const selection = runtime === "codex" ? args.filter((arg) => arg !== "--confirmed") : args;
  const { own, holder, spec, phase, branch, head, defaultBranch, docs, main, recordHead, plan, cwd, originKey, attempt } = syncPin;
  const pin = [own.source.runtime, own.source.key, own.id, holder.host, holder.user, spec, phase, branch, head,
    defaultBranch, docs, main, recordHead, plan, cwd, originKey, attempt];
  const binding = orientationKey(["sync", runtime, codexRoot, claudeRoot, revision, generation, selection, pin, digest], turn);
  return { binding, digest };
}

function operationFor(input: SharedCycleRequest, runner: Runner): (EntryOperation & { sync?: SyncEvidence }) | undefined {
  const { shared, generation, target, action, expectedOwn: own, cwd } = input;
  const common = { shared, generation, target };
  if (action !== "file-note" && (input.note !== undefined || input.receipt !== undefined)) return;
  if (action !== "sync" && input.syncReceipt !== undefined) return;
  if (action !== "confirm" && input.orientation !== undefined) return;
  if (action !== "confirm" && action !== "sync" && input.confirmed !== undefined) return;
  if (action === "resume" || action === "execute") return { ...common, action };
  if (action === "sync") {
    if (input.confirmed !== true || !input.syncReceipt || target.docs !== "main"
      || (target.fresh !== undefined && (input.runtime !== "codex" || target.fresh !== true))) return;
  } else if (action === "confirm") {
    if (input.confirmed !== true || !input.orientation) return;
  } else if (action !== "file-note" || input.receipt.schema !== 1 || "ok" in input.receipt
    || typeof input.note !== "string" || !noteBody(input.note)) return;
  const path = entryFile(gitAt(cwd, runner), own, target);
  if (!path.ok) return;
  const saved = parseJson(readEntry(path.value) ?? "");
  if (!isRecord(saved) || saved.schema !== 1 || saved.cwd !== cwd || saved.generation !== generation
    || !isDeepStrictEqual(saved.own, own) || !isDeepStrictEqual(saved.target, target) || !validHolder(saved.holder)) return;
  const { orientationTurn, holder } = saved;
  if (input.runtime === "codex" && orientationTurn !== undefined && typeof orientationTurn !== "string") return;
  if (input.runtime === "claude" && orientationTurn !== undefined) return;
  if (action === "file-note") {
    if (saved.stage !== "claim") return;
    if (saved.mode === "execute" && saved.resume === undefined && orientationTurn === undefined)
      return { ...common, action: "execute" };
    if (saved.mode !== "resume") return;
  } else if (saved.stage !== "orientation") return;
  const pin = action === "sync" ? saved.syncPin : action === "confirm" ? saved.confirmation : saved.resume;
  if (!isRecord(pin)) return;
  const { main, plan, recordHead, originKey } = pin;
  if (typeof main !== "string" || typeof originKey !== "string" || (plan !== "files" && plan !== "joined")
    || (recordHead !== null && typeof recordHead !== "string")) return;
  const confirmation: PickupConfirmation = { ...target, main, recordHead, plan, cwd, originKey, own, holder };
  const turn = typeof orientationTurn === "string" ? { orientationTurn } : {};
  if (action === "sync") {
    if (saved.confirmation !== null || typeof pin.attempt !== "string" || !pin.attempt
      || !isDeepStrictEqual({ ...confirmation, attempt: pin.attempt }, pin)) return;
    const sync: SyncEvidence = { kind: "sync", syncPin: { ...confirmation, attempt: pin.attempt }, digest: input.syncReceipt.digest };
    if (!isDeepStrictEqual(input.syncReceipt, receiptFor(input, sync, turn.orientationTurn))) return;
    return { ...common, action: "confirm", confirmed: true, confirmation, ...turn, sync };
  }
  if (action === "confirm" && (!isDeepStrictEqual(confirmation, pin)
    || input.orientation !== orientationKey(pin, turn.orientationTurn))) return;
  return { ...common, action: "confirm", confirmed: true, confirmation, ...turn };
}

async function select(input: SharedCycleRequest, operation: EntryOperation, deps: SharedCycleDeps): Promise<Start | undefined> {
  const { cwd, runtime, args, expectedOwn, codexRoot, claudeRoot, revision } = input;
  const managed = { expectedOwn, codexRoot, claudeRoot, revision, operation };
  if (runtime === "codex") {
    const result = await deps.codex({ cwd, args, managed });
    if (!result.ok) return;
    const turn = result.value.operation.orientationTurn;
    const expected = operation.action === "resume" ? { ...operation, orientationTurn: turn } : operation;
    if (expected.action !== "execute" && !turn) return;
    if (isDeepStrictEqual(result.value, { cwd, runtime, ...managed, operation: expected })) return result.value;
  } else if (runtime === "claude") {
    const result = await deps.claude({ kind: "managed", cwd, args, managed, confirmed: operation.confirmed });
    if (result.ok && result.value.kind === "managed"
      && isDeepStrictEqual(result.value.request, { cwd, runtime, ...managed })) return result.value.request;
  }
}

export async function runSharedCycle(input: SharedCycleRequest, deps: SharedCycleDeps = {
  runner: systemRunner, codex: selectCodexSharedRequest, claude: selectClaudeEntry, enter: runManagedEntry, edit: runManagedEdit,
  sync: runSyncEntry,
}, readers = managedReaders): Promise<Result<Outcome>> {
  let failure: Result<never> = invalid;
  try {
    const request = structuredClone(input);
    if (request.shared !== true || request.expectedOwn.source.runtime !== request.runtime) return invalid;
    const selected = operationFor(request, deps.runner);
    if (!selected || !validOperation(selected)) return request.action === "confirm" ? repeat : invalid;
    const { sync, ...op } = selected;
    const start = await select(request, op, deps);
    if (!start) return invalid;
    if (request.action === "sync") {
      if (!sync) return invalid;
      failure = uncertain;
      const { shared, generation, target, orientationTurn } = op;
      const operation = { shared, generation, target, action: "resume", orientationTurn } as const;
      const result = await deps.sync({ ...start, operation }, { ok: true, value: sync }, readers);
      if (!result.ok || result.partialClaim || result.stage || result.value.kind !== "reorient") return uncertain;
      const { head } = result.value.target;
      if (!validClaimSha(head) || target.head === head || !isDeepStrictEqual({ ...target, head }, result.value.target)) return uncertain;
      return { ok: true, value: { kind: "reorient", target: { ...target, head } } };
    }
    if (request.action === "file-note") {
      failure = interrupted;
      const write = fileHandoffNote(request.note);
      const edited = await deps.edit(start, request.receipt, (context) => {
        const { spec, phase } = request.target;
        const folder = resolveSpec(request.cwd, spec);
        return context.phase === phase && isDeepStrictEqual(folder, context.folder) ? write(context) : interrupted;
      }, readers);
      return edited.ok ? { ok: true, value: { kind: "local-note" } } : interrupted;
    }
    failure = request.action === "resume" ? repeat : uncertain;
    const entry = await deps.enter(start, readers);
    if (entry.partialClaim) return claimed;
    if (!entry.ok) return failure;
    const { value } = entry;
    if (value.kind === "orientation") {
      if (request.action !== "resume") return uncertain;
      if (value.syncRequired) {
        const proof = syncEvidence(value);
        if (!proof) return repeat;
        const syncReceipt = receiptFor(request, proof, start.operation.orientationTurn);
        return { ok: true, value: { kind: "orientation", pack: value.pack, syncReceipt } };
      }
      const orientation = value.confirmation && orientationKey(value.confirmation, start.operation.orientationTurn);
      return { ok: true, value: { kind: "orientation", pack: value.pack, ...(orientation && { orientation }) } };
    }
    if (request.action === "resume" || value.mode !== (request.action === "execute" ? "execute" : "resume")
      || !value.receipt) return uncertain;
    return { ok: true, value: { kind: "ready", pack: value.pack, receipt: value.receipt } };
  } catch { return failure; }
}
