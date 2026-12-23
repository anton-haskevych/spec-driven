import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { capacityLock } from "./capacity-lock";
import { changeIfUnchanged, createExclusive, readIfPresent } from "../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { checkoutPath, terminalWord } from "../launch/request";
import { sourceKey } from "../runtime/identity";
import type { SourceRef } from "../runtime/sessions";
import { participants } from "./machine-participants";
import type { CapacityScope } from "./worker-authority";

export const machineDirectory = () => join(homedir(), ".spec-driven", "crew");
export const unavailable = { ok: false, reason: "Machine participation unverified. Reconcile enrollment and preserve reservations." } as const;

export interface MachineIndex extends CapacityScope {
  directory: string;
  epoch: string;
  revision: string;
}

function identity(path: string) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isDirectory() || !checkoutPath(path) || realpathSync.native(path) !== path) throw Error("invalid directory");
  return [path, String(stat.dev), String(stat.ino), String(stat.birthtimeNs)];
}

function canonical(sources: readonly SourceRef[]) {
  const sorted = [...sources].sort((a, b) => sourceKey(a) < sourceKey(b) ? -1 : sourceKey(a) === sourceKey(b) ? 0 : 1);
  if (!sorted.length || sorted.some(s => !["codex", "claude"].includes(s.runtime) || !terminalWord(s.key))
    || new Set(sorted.map(sourceKey)).size !== sorted.length) throw Error("invalid sources");
  return sorted.map(({ runtime, key }) => ({ runtime, key }));
}

function binding(directory: string, epoch: string, repository: string) {
  return JSON.stringify({ schema: 1, directory: identity(directory), epoch, repository: identity(repository) });
}

function encode(scope: CapacityScope, directory: string, epoch: string) {
  const { machine, configured } = scope;
  const repositories = [...scope.repositories].sort();
  if (!terminalWord(machine) || !terminalWord(epoch) || !repositories.length || new Set(repositories).size !== repositories.length)
    throw Error("invalid inventory");
  const data = { schema: 1, directory: identity(directory), machine, epoch, configured: canonical(configured), repositories,
    ...(scope.claudeHome && { claudeHome: scope.claudeHome, homeIdentity: identity(scope.claudeHome) }) };
  const revision = Bun.CryptoHasher.hash("sha256", JSON.stringify(data), "hex");
  return { text: JSON.stringify({ ...data, revision }), revision };
}

function bound(directory: string, epoch: string, repository: string, enroll = false) {
  const bytes = binding(directory, epoch, repository);
  const state = stateDirIn(repository);
  if (enroll) mkdirSync(state, { recursive: true });
  identity(state);
  const file = join(state, "crew-machine.json");
  if (enroll && !lstatSync(file, { throwIfNoEntry: false })) return createExclusive(file, bytes, crypto.randomUUID());
  return lstatSync(file).isFile() && readIfPresent(file) === bytes;
}

const pathFor = (directory: string) => join(directory, "crew-members.json");

export function machineIndex(directory: string): MachineIndex | undefined {
  try {
    const path = pathFor(directory);
    if (!lstatSync(path).isFile()) return;
    const text = readIfPresent(path);
    const data = text && parseJson(text);
    if (!data || typeof data !== "object" || !("epoch" in data) || typeof data.epoch !== "string"
      || !("repositories" in data) || !Array.isArray(data.repositories)
      || !("configured" in data) || !Array.isArray(data.configured)
      || !("machine" in data) || typeof data.machine !== "string"
      || !("revision" in data) || typeof data.revision !== "string") return;
    const { epoch, machine, configured, repositories, revision } = data;
    const result = { directory, epoch, machine, configured, repositories, revision,
      ...("claudeHome" in data && typeof data.claudeHome === "string" && { claudeHome: data.claudeHome }) };
    const head = path + ".current";
    if (!lstatSync(head).isFile() || readIfPresent(head) !== revision) return;
    if (text === encode(result, directory, epoch).text && repositories.every(repo => bound(directory, epoch, repo))) return result;
  } catch { return; }
}

const pendingPath = (dir: string) => join(dir, "enrolling.json");

function finishEnrollment(directory: string, current: () => boolean) {
  const pending = pendingPath(directory);
  const file = lstatSync(pending, { throwIfNoEntry: false });
  if (!file) return true;
  if (!file.isFile() || file.nlink !== 1) return false;
  const bytes = readIfPresent(pending);
  if (!bytes) return false;
  const { scope, epoch, previous, text } = JSON.parse(bytes);
  if (!current() || !scope || typeof epoch !== "string" || encode(scope, directory, epoch).text !== text) return false;
  const path = pathFor(directory);
  const head = path + ".current";
  const before = previous === null ? undefined : JSON.parse(previous);
  if (before && (before.epoch !== epoch || before.machine !== scope.machine || encode(before, directory, epoch).text !== previous
    || before.repositories.some((repo: string) => !scope.repositories.includes(repo) || !bound(directory, epoch, repo))
    || before.configured.some((source: SourceRef) => !scope.configured.some((s: SourceRef) => sourceKey(s) === sourceKey(source))))) return false;
  const manifest = readIfPresent(path);
  const revision = readIfPresent(head);
  const intended = encode(scope, directory, epoch).revision;
  if (manifest !== (previous ?? undefined) && manifest !== text) return false;
  if (revision !== before?.revision && !(manifest === text && revision === intended)) return false;
  for (const repo of scope.repositories) {
    if (!current() || !bound(directory, epoch, repo, manifest !== text)) return false;
  }
  if (manifest !== text && (!current() || !changeIfUnchanged(path, manifest, text))) return false;
  if (revision !== intended && (!current() || !changeIfUnchanged(head, revision, intended))) return false;
  return current() && machineIndex(directory)?.revision === intended && changeIfUnchanged(pending, bytes);
}

export function reconcileEnrollment(directory: string) {
  try {
    if (!lstatSync(pendingPath(directory), { throwIfNoEntry: false })) return true;
    const lock = capacityLock(directory);
    if (!lock) return false;
    try { return finishEnrollment(directory, lock.current); }
    finally { lock.release(); }
  } catch { return false; }
}

export interface MachineMigration {
  ordinary?: true;
  scope: CapacityScope;
  runner: Runner;
  // The installer verifies earlier launchers cannot bypass this boundary and reconciles outstanding work.
  verify(scope: CapacityScope, binding?: Pick<MachineIndex, "epoch" | "revision">): "reconciled" | "drained" | undefined;
}

export function registerMachine(directory: string, migration: MachineMigration): Result<MachineIndex> {
  try {
    const scope = structuredClone(migration.scope);
    identity(directory);
    const lock = capacityLock(directory);
    if (!lock) return unavailable;
    try {
      if (!finishEnrollment(directory, lock.current)) return unavailable;
      const path = pathFor(directory);
      const file = lstatSync(path, { throwIfNoEntry: false });
      if ((file && !file.isFile()) || lstatSync(path + "." + process.pid, { throwIfNoEntry: false })) return unavailable;
      const previous = readIfPresent(path);
      const index = machineIndex(directory);
      if (!index && (previous !== undefined || lstatSync(path, { throwIfNoEntry: false }))) return unavailable;
      if (index && index.claudeHome && index.claudeHome !== scope.claudeHome) return unavailable;
      if (index && (scope.machine !== index.machine || index.repositories.some(r => !scope.repositories.includes(r))
        || index.configured.some(s => !scope.configured.some(c => sourceKey(c) === sourceKey(s))))) return unavailable;
      const epoch = index?.epoch ?? crypto.randomUUID();
      const { text, revision } = encode(scope, directory, epoch);
      const head = path + ".current";
      if ((!index && lstatSync(head, { throwIfNoEntry: false })) || lstatSync(head + "." + process.pid, { throwIfNoEntry: false }))
        return unavailable;
      for (const repository of scope.repositories) {
        const dir = gitCommonDir(gitAt(repository, migration.runner));
        if (!dir.ok || realpathSync.native(dir.value) !== repository) return unavailable;
      }
      if (text !== previous) {
        const records = participants(scope, migration.ordinary ? "ordinary" : false);
        if (!records) return unavailable;
        const proof = migration.verify(structuredClone(scope), { epoch, revision });
        if (proof === "drained" && (records.launches.size || [...records.workers.values()].some(rows => rows.length))) return unavailable;
        if ((proof !== "drained" && proof !== "reconciled") || !lock.current()) return unavailable;
        const intent = JSON.stringify({ scope, epoch, previous: previous ?? null, text });
        if (!createExclusive(pendingPath(directory), intent, crypto.randomUUID()) || !finishEnrollment(directory, lock.current)) return unavailable;
      }
      const saved = machineIndex(directory);
      return saved && lock.current() ? { ok: true, value: saved } : unavailable;
    } finally { lock.release(); }
  } catch { return unavailable; }
}

export type Enrollment = Pick<MachineMigration, "scope" | "verify" | "ordinary"> & { readonly problem?: string };

export function prepareMachine(directory: string, repository: string, runner: Runner, enrollment?: Enrollment) {
  if (!reconcileEnrollment(directory)) return;
  const current = machineIndex(directory);
  if (current?.repositories.includes(repository) && (!enrollment
    || (enrollment.scope.claudeHome === current.claudeHome && enrollment.scope.machine === current.machine
      && enrollment.scope.configured.every(s => current.configured.some(c => sourceKey(c) === sourceKey(s)))
      && enrollment.scope.repositories.every(r => current.repositories.includes(r))))) return current;
  if (!enrollment || !enrollment.scope.repositories.includes(repository)) return;
  const registered = registerMachine(directory, { ...enrollment, runner });
  return registered.ok ? registered.value : undefined;
}

