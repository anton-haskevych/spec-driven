import { isDeepStrictEqual } from "node:util";
import { isOffered, UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import { checkoutPath, terminalWord } from "../launch/request";
import { parseLaunchTitle, SPEC_NAME } from "../launch/title";
import { sameSession, sameSource, sourceKey } from "../runtime/identity";
import type { SessionRef, SourceCoverage, SourceRef } from "../runtime/sessions";
import type { AgentState } from "../sessions/agents";
import type { VerifyLease } from "../workspaces/coordination";
import type { ReservationContext, ReservationRequest, RunCapacity } from "./reservations";
import { targetKey } from "./reservations-document";
import type { Caps, LaunchedEntry } from "./run-state";
import { validReservation, type WorkerReservation } from "./worker-ownership";

type Controller = Pick<WorkerReservation, "machine" | "user"> & { session: SessionRef };

export interface WorkerRun extends Pick<WorkerReservation, "repository" | "run" | "generation"> {
  owner: Controller;
  capacityScope?: CapacityScope;
  runner: string;
  spec: string | null;
}

type LegacyWorker = Pick<WorkerReservation, "repository" | "run" | "machine">
  & Pick<LaunchedEntry, "title"> & { state: AgentState };

export interface CapacityScope {
  claudeHome?: string;
  machine: string;
  epoch?: string;
  configured: readonly SourceRef[];
  repositories: readonly string[];
}

export function capacityDigest({ machine, configured, repositories, epoch }: CapacityScope): string {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([machine, configured.map(sourceKey), repositories, ...(epoch ? [epoch] : [])]), "hex");
}

export interface CapacityInventory {
  sample: string;
  machine: string;
  complete: boolean;
  repositories: {
    repository: string;
    claims: SourceRef[];
    registrations: SourceRef[];
    launches: SessionRef[];
    jobs: SessionRef[];
  }[];
}

export function validateCapacitySources(expected: CapacityScope, observed: CapacityInventory,
  coverage: readonly SourceCoverage[], required: readonly SourceRef[]): boolean {
  if (!Array.isArray(expected.repositories) || !Array.isArray(expected.configured) || !Array.isArray(coverage)) return false;
  const roots = new Set(expected.repositories);
  if (observed.complete !== true || observed.machine !== expected.machine || !token(expected.machine)
    || !roots.size || roots.size !== expected.repositories.length || !Array.isArray(observed.repositories)) return false;
  const configured = new Set(expected.configured.map(sourceKey));
  const seen = new Set<string>();
  if (!configured.size || configured.size !== expected.configured.length) return false;
  for (const { source, state } of coverage) {
    const key = sourceKey(source);
    if (seen.has(key) || !token(source.key)
      || state !== (configured.has(key) ? "complete" : "verified-absent")) return false;
    seen.add(key);
  }
  const covered = (source: SourceRef) => configured.has(sourceKey(source)) && seen.has(sourceKey(source));
  if (!expected.configured.every(covered) || !required.every(covered)) return false;
  for (const { repository, claims, registrations, launches, jobs } of observed.repositories) {
    if (!roots.delete(repository) || !checkoutPath(repository)
      || ![claims, registrations, launches, jobs].every(Array.isArray)
      || !claims.every(covered) || !registrations.every(covered)
      || ![...launches, ...jobs].every(ref => token(ref.id) && covered(ref.source))) return false;
  }
  return roots.size === 0;
}

export interface WorkerAuthorityEvidence {
  sample: string;
  caller: Controller;
  current: WorkerRun;
  state: "running" | "paused" | "stood-down" | "finished";
  caps: Caps;
  selection?: { request: ReservationRequest; specOwner: string | null };
  coverage: "complete" | "incomplete";
  legacy: readonly LegacyWorker[];
  otherRepositoryReservations: readonly WorkerReservation[];
}

export interface CapacityJob {
  repository: string;
  background?: boolean;
  jobId?: string;
  cwd: string;
  name?: string;
  state: WorkerAuthorityEvidence["legacy"][number]["state"];
}

export type Capacity = Pick<WorkerAuthorityEvidence, "legacy" | "otherRepositoryReservations">;

export type ReadAuthority<T extends WorkerAuthorityEvidence> =
  (sample: string, verify: VerifyLease, request?: ReservationRequest) => Promise<Result<T>>;

const CHANGED = { ok: false, reason: "crew run or controller changed; verify ownership before continuing" } as const;
const UNSAFE = { ok: false, reason: "worker capacity unverified; preserve reservations" } as const;

const token = (value: string) => typeof value === "string" && value.trim() === value && terminalWord(value);

function sameController(a: Controller, b: Controller): boolean {
  return a.machine === b.machine && a.user === b.user && sameSession(a.session, b.session);
}

function authorized(expected: WorkerRun, { current, caller }: WorkerAuthorityEvidence): boolean {
  const { repository, run, generation, runner, spec, owner } = expected;
  const { source, id } = owner.session;
  return checkoutPath(repository) && (spec === null || (token(spec) && SPEC_NAME.test(spec)))
    && runner !== UNKNOWN && owner.user !== UNKNOWN && owner.machine !== UNKNOWN
    && [run, generation, runner, owner.machine, owner.user, source.key, id].every(token)
    && (source.runtime === "codex" || source.runtime === "claude")
    && current.repository === repository && current.run === run && current.generation === generation
    && current.runner === runner && current.spec === spec
    && sameController(owner, current.owner) && sameController(owner, caller);
}

function allowed(request: ReservationRequest, { current, state, selection }: WorkerAuthorityEvidence): boolean {
  return state === "running" && !!selection && isDeepStrictEqual(selection.request, request)
    && (!current.capacityScope || current.capacityScope.configured.some(source => sameSource(source, request.source)))
    && request.machine === current.owner.machine && request.user === current.owner.user
    && (current.spec === null || request.target.spec === current.spec)
    && (selection.specOwner === null || (token(selection.specOwner) && isOffered(selection.specOwner, current.runner)));
}

export { accountCapacity } from "./machine-accounting";

function capacity(evidence: WorkerAuthorityEvidence, request?: ReservationRequest): Result<RunCapacity> {
  const { current, caps, legacy, otherRepositoryReservations } = evidence;
  const { repository, run, generation, owner } = current;
  if (evidence.coverage !== "complete" || !Array.isArray(legacy) || !Array.isArray(otherRepositoryReservations)
    || ![caps.workers, caps.babysitters].every(n => Number.isSafeInteger(n) && n >= 0)) return UNSAFE;
  let { workers, babysitters } = caps;
  let otherMachineWorkers = 0;
  for (const job of legacy) {
    const title = parseLaunchTitle(job.title);
    if (!title || (title.sub !== "execute" && title.sub !== "babysit")
      || !checkoutPath(job.repository) || !token(job.run) || !token(job.machine) || job.machine === UNKNOWN) return UNSAFE;
    const id = title.sub === "execute" ? title.phase : title.group;
    if (!id) return UNSAFE;
    if (job.repository === repository) {
      if (request && targetKey(request.target) === targetKey({ kind: title.sub, spec: title.spec, id })) {
        return { ok: false, reason: "worker target already held by a legacy launch" };
      }
      if (job.run === run) {
        if (title.sub === "execute") workers--;
        else babysitters--;
      }
    }
    if (job.machine === owner.machine && title.sub === "execute"
      && job.state !== "done" && job.state !== "stopped") otherMachineWorkers++;
  }
  for (const job of otherRepositoryReservations) {
    if (!validReservation(job) || job.machine === UNKNOWN || !checkoutPath(job.repository) || job.repository === repository) return UNSAFE;
    if (job.machine === owner.machine && job.target.kind === "execute") otherMachineWorkers++;
  }
  const capsAfterUnreservedWork = { workers: Math.max(0, workers), babysitters: Math.max(0, babysitters) };
  return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork, otherMachineWorkers, otherRepositoryReservations } };
}

export function workerAuthority<T extends WorkerAuthorityEvidence>(
  expected: WorkerRun, read: ReadAuthority<T>, check?: (evidence: T, capacity: RunCapacity) => Result<true>,
): ReservationContext["refresh"] {
  const bound = structuredClone(expected);
  const savedScope = /^[a-f0-9]{64}\.([a-f0-9]{64})$/.exec(bound.generation)?.[1];
  return async (verify, request) => {
    try {
      const held = verify();
      if (!held.ok) return held;
      const sample = crypto.randomUUID();
      const result = await read(sample, verify, request);
      if (!result.ok) return result;
      const stillHeld = verify();
      if (!stillHeld.ok) return stillHeld;
      const evidence = result.value;
      if (evidence.sample !== sample || !authorized(bound, evidence)) return CHANGED;
      const scope = evidence.current.capacityScope;
      // Recovery from a reservation retains the scoped generation but not the inventory.
      if (savedScope && (!scope || savedScope !== capacityDigest(scope))) return CHANGED;
      const recovering = !request && check && !bound.capacityScope && savedScope;
      if (!recovering && !isDeepStrictEqual(bound.capacityScope, scope)) return CHANGED;
      if (request && !allowed(request, evidence)) return { ok: false, reason: "crew launch no longer authorized" };
      const available = capacity(evidence, request);
      if (!available.ok || !check) return available;
      const checked = check(evidence, available.value);
      if (!checked.ok) return checked;
      const final = verify();
      return final.ok ? available : final;
    } catch {
      return UNSAFE;
    }
  };
}
