import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { CLAIM_REFS, claimRef } from "../../../../claims/remote-payload";
import { decodeOriginClaimListing } from "../../../../claims/remote-read";
import { originClaimListing } from "../../../../claims/origin-claims";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import { matchingMirror, validHolder } from "../../../../claims/managed-owner";
import { claimOriginKey } from "../../../../claims/managed-store";
import type { Holder } from "../../../../claims/remote-payload";
import { authorName, gitAt, gitCommonDir, stateDirIn, type Git } from "../../../../core/git";
import type { Runner } from "../../../../core/run";
import { runFileName } from "../../../../crew/deps";
import { machineIndex } from "../../../../crew/machine-index";
import { participant, participants } from "../../../../crew/machine-participants";
import { capacityDigest, validateCapacitySources, type CapacityScope, type WorkerRun } from "../../../../crew/worker-authority";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../../../launch/request";
import { SPEC_NAME } from "../../../../launch/title";
import { RECORD_REF } from "../../../../record/layout";
import { directRecordTip, gitRecordPort } from "../../../../record/ref";
import { readRecordSnapshot } from "../../../../record/view";
import { CLAUDE_CODE_SOURCE } from "../../../../sessions/session-doc";
import { loadProtectedWorkspaces } from "../../../../workspaces/list";
import { sameSession, sameSource, sessionKey } from "../../../../runtime/identity";
import type { SessionRef, SourceRef } from "../../../../runtime/sessions";
import { unchangedWriterOrigin } from "../../../../runtime/writer-state";
import { controllerRecord } from "../../../../runtime/codex/crew-controller-record";
import { observedCapacity, type CapacityObservation } from "./crew-registry-capacity";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { parseJson } from "../../../../core/json";
import { isRecord } from "../../../../core/frontmatter";
import { pending, singleRun, type CrewWorkerAuthority } from "./crew-worker-read";
import type { NativeWorkspace } from "../../../../runtime/codex/managed";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

export interface Native {
  own: SessionRef;
  holder: Holder;
  common: string;
}

export interface CapacityReader {
  expected: CapacityScope;
  directory?: string;
  exclusive?(): boolean;
  observe(sample: string, scope?: CapacityScope): Promise<CapacityObservation>;
  current(): Promise<boolean>;
}

export function validNative(live: NativeWorkspace, own: SessionRef, cwd: string, exclusive?: SourceRef) {
  return live.snapshot.coverage.every(row => row.state === "complete") && validController(live, own, cwd, exclusive);
}

function validController({ snapshot: { coverage, sessions } }: NativeWorkspace, own: SessionRef, cwd: string, exclusive?: SourceRef) {
  const self = sessions.find(s => sameSession(s.ref, own));
  const sources = exclusive ? [exclusive] : [LOCAL_CODEX, CLAUDE_CODE_SOURCE];
  return coverage.length === sources.length && sources.every(source =>
    coverage.some(row => sameSource(source, row.source)))
    && sessions.every(({ ref }) => terminalWord(ref.id) && sources.some(source => sameSource(ref.source, source)))
    && sessions.every(({ ref, parent, continuation }) =>
      [parent, continuation].every(other => !other || sameSource(ref.source, other.source)))
    && new Set(sessions.map(s => sessionKey(s.ref))).size === sessions.length
    && self?.cwd === cwd && self.status === "busy" && !self.parent && !self.continuation && !self.attention;
}

export function trackedRegistry(git: Git) {
  const tip = directRecordTip(git);
  const port = gitRecordPort(git);
  if (tip?.kind !== "at" || !port) return;
  const read = readRecordSnapshot(port, tip.sha);
  if (read.ok) return read.value;
}

export function controllerProject(cwd: string, native: Native, runner: Runner) {
  const git = gitAt(cwd, runner);
  const { common, holder } = native;
  const dir = gitCommonDir(git);
  const remote = git.out(["remote", "get-url", "--all", "origin"]);
  if (!dir.ok || realpathSync.native(dir.value) !== common || !remote.ok || !checkoutPath(remote.value)
    || !validHolder(holder) || authorName(git) !== holder.user) return;
  const origin = claimOriginKey(git);
  const trees = loadProtectedWorkspaces(git);
  const main = trees.ok && trees.value[0];
  if (!origin.ok || !origin.value || !main || main.path !== cwd || !main.branch || main.locked) return;
  return { origin: origin.value, originUrl: remote.value, main, trees: trees.value.map(t => t.path) };
}

function registeredWorkers(common: string, git: Git) {
  const rows = participant(common)?.workers;
  if (!rows) return;
  const trees = loadProtectedWorkspaces(git);
  if (!trees.ok) return;
  const workers = [];
  for (const row of rows) {
    if (row.state !== "owned") continue;
    const tree = trees.value.find(t => t.path === row.handle.reservation.cwd);
    if (!tree?.branch || tree.isMain || tree.detached || tree.prunable || tree.locked) return;
    workers.push({ ...row.handle, branch: tree.branch });
  }
  return workers;
}

function project(cwd: string, spec: string | null, native: Native, runner: Runner) {
  const base = controllerProject(cwd, native, runner);
  if (!base) return;
  const { common, holder } = native;
  const file = stateDirIn(common, "crew", runFileName(spec ?? undefined));
  const instance = writerInstance(file);
  const run = singleRun(cwd, runner, spec);
  if (!run || run.run.runner !== holder.user || !isDeepStrictEqual(instance, writerInstance(file))
    || !Object.values(run.run.caps).every(n => Number.isSafeInteger(n) && n >= 0)) return;
  if (!run.originalVersion) return { ...base, instance, version: run.version, originalVersion: undefined };
  // Only an in-place pause of the enrolled file may preserve an existing dispatch.
  const rows = participant(common)?.workers;
  const held = rows?.[0];
  if (rows?.length !== 1 || (held?.state !== "owned" && held?.state !== "archive-pending")) return;
  const { generation } = held.handle.reservation;
  if (!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(generation)) return;
  const saved = parseJson(readEntry(stateDirIn(common, "crew-request-" + generation + ".json")) ?? "");
  if (!isRecord(saved) || !Array.isArray(saved.instance) || saved.instance.length !== 4
    || !isDeepStrictEqual(instance.slice(0, 3), saved.instance.slice(0, 3))) return;
  return { ...base, instance: saved.instance, version: run.version, originalVersion: run.originalVersion };
}

function registeredRun(start: NonNullable<ReturnType<typeof project>>, registration: string, native: Native,
  { spec, scope }: { spec: string | null; scope: CapacityScope }): WorkerRun {
  const { common, own, holder: { host, user } } = native;
  const base = Bun.CryptoHasher.hash("sha256", JSON.stringify([start.origin, start.instance, start.originalVersion ?? start.version, registration]), "hex");
  return { repository: common, spec, run: spec ?? runFileName(undefined), runner: user,
    generation: base + "." + capacityDigest(scope), capacityScope: structuredClone(scope),
    owner: { session: structuredClone(own), user, machine: host } };
}

function assignedOrigin(git: Git, native: Native, worker: WorkerHandle | undefined, tip: string) {
  const refs = [tip + "\t" + RECORD_REF];
  if (!worker) return unchangedWriterOrigin(git, refs);
  const local = participant(native.common);
  const row = local?.workers[0];
  if (!local || local.workers.length !== 1 || row?.state !== "owned" || !sameWorker(row.handle, worker)) return false;
  if (!local.claims.length) return unchangedWriterOrigin(git, refs);
  const mirror = local.claims[0];
  const { target, cwd } = worker.reservation;
  if (!mirror || local.claims.length !== 1 || target.kind !== "execute" || mirror.claim.spec !== target.spec
    || mirror.claim.phase !== target.id || mirror.claim.workspace !== cwd || !sameSession(mirror.claim.ref, worker.session)) return false;
  const listing = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  const claims = listing.ok && decodeOriginClaimListing(listing.value, () => CLAUDE_CODE_SOURCE);
  const claim = claims && claims.ok && claims.value[0];
  return !!claim && matchingMirror(mirror, claim, native.holder)
    && unchangedWriterOrigin(git, [...refs, claim.sha + "\t" + claimRef(target.spec, target.id)]);
}

interface RegistryInputs {
  assignment?: WorkerHandle;
  runner: Runner;
  capacity: CapacityReader | undefined;
}

export function registryReader(cwd: string, spec: string | null, native: Native, inputs: RegistryInputs): CrewWorkerAuthority["read"] {
  const { runner, capacity: port } = inputs;
  if (!port) return async () => pending;
  const original = structuredClone(port.expected);
  const directory = port.directory;
  let pinned: { identity: string; tip: string } | undefined;
  return async (sample, verify, publication) => {
    try {
      const index = directory ? machineIndex(directory) : undefined;
      if (directory && (!index || index.epoch !== original.epoch || !participants(index))) return pending;
      const expected = index ?? original;
      if (!expected || !verify().ok || !terminalWord(sample) || (spec !== null && !SPEC_NAME.test(spec))
        || !sameSource(native.own.source, LOCAL_CODEX) || expected.machine !== native.holder.host
        || !expected.repositories.includes(native.common) || !isDeepStrictEqual(original, port.expected)) return pending;
      const observation = structuredClone(await port.observe(sample, structuredClone(expected)));
      const { live } = observation;
      const exclusive = port.exclusive && { sample, source: LOCAL_CODEX, current: port.exclusive };
      if (exclusive && (!index || !exclusive.current() || !isDeepStrictEqual(index.configured, [LOCAL_CODEX]))) return pending;
      if (!verify().ok || observation.sample !== sample || !isDeepStrictEqual(original, port.expected)
        || !validController(live, native.own, cwd, exclusive?.source) || !validateCapacitySources(expected, observation,
          live.snapshot.coverage, live.snapshot.sessions.map(row => row.ref.source))) return pending;
      const start = project(cwd, spec, native, runner);
      if (!start?.main.branch || !verify().ok) return pending;
      const git = gitAt(cwd, runner);
      const view = trackedRegistry(git);
      if (view?.tip.kind !== "at") return pending;
      const workers = registeredWorkers(native.common, git);
      if (!workers) return pending;
      const registration = controllerRecord(view, spec, native, { path: cwd, branch: start.main.branch, workers });
      if (!registration?.version) return pending;
      // An additive census change cannot change an already approved local controller.
      const stable = index ? { epoch: index.epoch, machine: index.machine, configured: [native.own.source],
        repositories: [native.common] } : expected;
      const run = registeredRun(start, registration.version, native, { spec, scope: stable });
      const context = { trees: start.trees, required: registration.required, sample, exclusive };
      const inspect = () => observedCapacity({ ...run, capacityScope: expected }, observation, context, runner);
      const capacity = inspect();
      if (!capacity.ok) return capacity;
      if (!verify().ok || !await port.current() || !verify().ok || !isDeepStrictEqual(original, port.expected)
        || !isDeepStrictEqual(start, project(cwd, spec, native, runner))
        || !assignedOrigin(git, native, inputs.assignment, view.tip.sha)
        || !isDeepStrictEqual(view.tip, directRecordTip(git)) || !isDeepStrictEqual(capacity, inspect()) || !verify().ok
        || (index && machineIndex(index.directory)?.revision !== index.revision)) return pending;
      const identity = JSON.stringify([run, start.main]);
      if (publication && (!pinned || publication.tip !== view.tip.sha || !publication.follows(pinned.tip))) return pending;
      pinned ??= { identity, tip: view.tip.sha };
      if (pinned.identity !== identity || (!publication && pinned.tip !== view.tip.sha)) return pending;
      const registry = { identity, tip: view.tip.sha };
      return { ok: true, value: { sample, ...(exclusive && { exclusive }), controllers: [run], registry, coverage: "complete", version: start.version, held: [], ...capacity.value } };
    } catch { return pending; }
  };
}
