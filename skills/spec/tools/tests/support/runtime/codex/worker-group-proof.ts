import { isDeepStrictEqual } from "node:util";
import { basename, dirname } from "node:path";
import { readdirSync } from "node:fs";
import { createExclusive, removeIfUnchanged } from "../../../../claims/atomic-file";
import { isRecord } from "../../../../core/frontmatter";
import { parseJson } from "../../../../core/json";
import type { Result } from "../../../../core/result";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { GENERATION } from "../../../../runtime/writer-contract";
import { pending } from "./crew-worker-read";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { commandKind, workerShell } from "./worker-group-command";
import { processId, type WorkerGroups } from "./worker-groups";
import { sameCommand, workerHold } from "./worker-live";
import { workerToken } from "../../../../runtime/codex/worker-pages";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

type Row = Record<string, unknown>;
export interface GroupScope {
  handle: WorkerHandle;
  marker: string;
  root: string;
  groups: WorkerGroups;
  current(): boolean;
  reports?: string;
}

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const path = (scope: GroupScope, item: string) => scope.marker + ".group." + digest(item);

function observed(scope: GroupScope, raw: unknown, item: Row) {
  if (!isRecord(raw) || !Array.isArray(raw.args) || !raw.args.every(a => typeof a === "string")
    || typeof raw.legacy !== "boolean" || !isRecord(raw.leader) || typeof raw.nonce !== "string" || !GENERATION.test(raw.nonce)) return;
  const { handle, root, marker, groups } = scope;
  const { pid, group, parent, start, executable } = raw.leader;
  const command = workerShell(handle, root, raw.args, raw.legacy);
  if (!command || item.type !== "commandExecution" || !workerToken(item.id) || item.command !== command
    || item.source !== "unifiedExecStartup" || item.cwd !== handle.reservation.cwd
    || (item.processId !== null && !workerToken(item.processId)) || !processId(pid) || group !== pid
    || !workerToken(start) || !workerToken(parent) || parent !== groups.parent() || executable !== process.execPath
    || !isDeepStrictEqual(raw.handle, handle) || raw.dispatch !== digest([marker, readEntry(marker + ".worker")])) return;
  const kind = commandKind(handle, raw.args);
  if (raw.terminal !== item.processId || (kind === "handoff" && (typeof raw.reports !== "string" || raw.reports !== scope.reports))) return;
  return { pid, kind, item: item.id };
}

function live(scope: GroupScope, request: unknown, item: Row) {
  const seen = observed(scope, request, item);
  if (!seen || !isRecord(request) || item.status !== "inProgress" || item.exitCode !== null
    || !isDeepStrictEqual(scope.groups.leader(seen.pid), request.leader)
    || scope.groups.members(seen.pid) !== "present" || !scope.current()) return;
  return seen;
}

function seal(request: unknown, started: Row, challenge: string) {
  return JSON.stringify({ request, item: started.id, started, challenge });
}

function observations(marker: string) {
  const prefix = basename(marker) + ".group.";
  return readdirSync(dirname(marker)).filter(name => name.startsWith(prefix));
}

export function hasGroupEvidence(marker: string) {
  return observations(marker).length > 0;
}

export function pendingGroupStep(marker: string, handle: WorkerHandle) {
  const text = readEntry(marker + ".group.request");
  const request = text && parseJson(text);
  if (isRecord(request) && Array.isArray(request.args) && request.args.every(arg => typeof arg === "string")
    && isDeepStrictEqual(request.handle, handle)) return commandKind(handle, request.args);
}

export function witnessCommand(scope: GroupScope, actions: readonly Row[]) {
  const file = scope.marker + ".group.request";
  const text = readEntry(file);
  if (!text) return false;
  const proposal = parseJson(text);
  if (!isRecord(proposal) || "terminal" in proposal) return false;
  const running = actions.filter(a => a.type === "commandExecution" && a.status === "inProgress");
  if (running.length !== 1 || running[0] !== actions[0]) return false;
  const request = { ...proposal, terminal: running[0]!.processId };
  const seen = live(scope, request, running[0]!);
  if (!seen || readEntry(file) !== text) return false;
  const record = path(scope, seen.item);
  const saved = readEntry(record);
  if (!saved) return createExclusive(record, seal(request, running[0]!, crypto.randomUUID()), crypto.randomUUID());
  const previous = parseJson(saved);
  return isRecord(previous) && isDeepStrictEqual(previous.request, request) && previous.item === seen.item
    && isRecord(previous.started) && sameCommand(previous.started, running[0]!);
}

// A claim or release can briefly change the mirrored records under its lease.
// Waiting on that same live leader confers no mutation or cleanup authority.
export function witnessedLeader(scope: GroupScope, item: Row) {
  if (!workerToken(item.id)) return false;
  const text = readEntry(path(scope, item.id));
  const receipt = text && parseJson(text);
  return isRecord(receipt) && receipt.item === item.id && !!live(scope, receipt.request, item);
}

// The controller chooses the item from the original native connection. The
// worker checks that observation against its own live leader before any effect.
async function witness(scope: GroupScope, proposal: { nonce: string }, local?: Row) {
  const { marker, groups } = scope;
  const before = new Set(observations(marker));
  const file = marker + ".group.request";
  const text = JSON.stringify(proposal);
  if (!createExclusive(file, text, proposal.nonce)) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    const fresh = observations(marker).filter(name => !before.has(name) && /\.group\.[a-f0-9]{64}$/.test(name));
    if (!fresh.length) { await new Promise<void>(resolve => setImmediate(resolve)); continue; }
    if (fresh.length !== 1) return;
    const record = dirname(marker) + "/" + fresh[0];
    const receipt = readEntry(record);
    const parsed = receipt && parseJson(receipt);
    if (!receipt || !isRecord(parsed) || !isRecord(parsed.started) || !workerToken(parsed.item)
      || typeof parsed.challenge !== "string" || !GENERATION.test(parsed.challenge)
      || record !== path(scope, parsed.item) || (local && !sameCommand(local, parsed.started))) return;
    const request = { ...proposal, terminal: parsed.started.processId };
    if (receipt !== seal(request, parsed.started, parsed.challenge) || live(scope, request, parsed.started)?.pid !== groups.pid
      || !removeIfUnchanged(file, text)) return;
    return { record, receipt };
  }
}

export async function witnessedStep(scope: GroupScope, input: { args: readonly string[]; legacy: boolean },
  actions: readonly Row[], run: () => Promise<Result<string>>): Promise<Result<string>> {
  const { handle, marker, groups } = scope;
  const request = { ...input, handle, nonce: crypto.randomUUID(), leader: groups.leader(groups.pid),
    reports: scope.reports, dispatch: digest([marker, readEntry(marker + ".worker")]) };
  if (!request.leader || request.leader.pid !== groups.pid || groups.members(groups.pid) !== "present"
    || !scope.current() || !workerShell(handle, scope.root, input.args, input.legacy)) return workerHold("the command and live process group");
  const running = actions.filter(a => a.type === "commandExecution" && a.status === "inProgress");
  const local = running[0];
  if (local && (running.length !== 1 || local !== actions[0]
    || live(scope, { ...request, terminal: local.processId }, local)?.pid !== groups.pid)) return workerHold("the current command");
  const confirmed = await witness(scope, request, local);
  if (!confirmed) return workerHold("the controller's live command observation");
  const { record, receipt } = confirmed;
  const line = stamp(record, receipt);
  const result = await run();
  if (!result.ok) return result;
  if (!scope.current() || readEntry(record) !== receipt
    || line !== stamp(record, receipt) || !isDeepStrictEqual(groups.leader(groups.pid), request.leader)) return pending;
  return { ok: true, value: line + "\n" + result.value };
}

function stamp(record: string, text: string) {
  return "Crew command " + digest([writerInstance(record), text]);
}

export function drainedCommands(scope: GroupScope, actions: readonly Row[]) {
  const files = observations(scope.marker);
  const commands = actions.filter(a => a.type === "commandExecution").toReversed();
  if (!commands.length || commands.length !== files.length) return;
  const seen = new Set<number>();
  const steps = [];
  const stamps = [];
  let handoff: string | undefined;
  for (const item of commands) {
    if (!workerToken(item.id) || item.status !== "completed" || item.exitCode !== 0) return;
    const record = path(scope, item.id);
    const text = readEntry(record);
    const receipt = text && parseJson(text);
    if (!text || !isRecord(receipt) || receipt.item !== item.id || typeof receipt.challenge !== "string"
      || !GENERATION.test(receipt.challenge) || !isRecord(receipt.started) || !sameCommand(receipt.started, item)) return;
    const row = observed(scope, receipt.request, item);
    const line = stamp(record, text);
    if (!row || seen.has(row.pid) || typeof item.aggregatedOutput !== "string" || !item.aggregatedOutput.startsWith(line + "\n")) return;
    const state = scope.groups.members(row.pid);
    if (state !== "empty") return state === "present" ? "present" : undefined;
    seen.add(row.pid);
    steps.push(row.kind);
    stamps.push(line);
    if (row.kind === "handoff") handoff = item.aggregatedOutput;
  }
  if (!/^claim (test )+commit (tick )+note handoff$/.test(steps.join(" ")) || !scope.current()) return;
  if (handoff) return { digest: digest(stamps), handoff };
}
