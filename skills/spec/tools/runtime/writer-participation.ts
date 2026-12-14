import { isAbsolute, resolve, sep } from "node:path";
import type { ClaimDocument } from "../claims/document";
import { validHolder } from "../claims/managed-owner";
import type { RemoteClaimDocument } from "../claims/remote-documents";
import { sameHolder, type Holder } from "../claims/remote-payload";
import type { Result } from "../core/result";
import { sameHost, type SessionActor } from "../sessions/session-doc";
import type { Workspace } from "../workspaces/list";
import { sameSession, sameSource, sessionKey, sourceKey } from "./identity";
import type { SessionRef, SessionSnapshot, SourceRef } from "./sessions";

interface WriterObservation {
  source: SourceRef;
  cwd: string;
  state: "complete" | "partial" | "unsupported";
  sessions: readonly {
    ref: SessionRef;
    cwd: string;
    loaded: "not-participating" | readonly { revisionAtLoad: string }[];
  }[];
}

export interface WriterParticipationInput {
  currentPath: string;
  protectedWorkspaces: readonly Pick<Workspace, "path">[];
  physicalDirectories: ReadonlyMap<string, string>;
  startDirs: ReadonlyMap<string, string>;
  own: SessionRef;
  holder: Holder;
  snapshot: SessionSnapshot;
  documents: readonly ClaimDocument[];
  remoteDocuments: readonly RemoteClaimDocument[];
  activeRegistrations: readonly SessionActor[];
  localJobs: readonly SessionRef[];
  hosts: readonly WriterObservation[];
}

const UNKNOWN = { ok: false, reason: "cannot verify project writers; refresh native evidence and reconcile active jobs" } as const;
const RESTART = { ok: false, reason: "missing or ambiguous project writer selection; restart older spec sessions" } as const;

function canonical(path: string | undefined): path is string {
  return !!path && isAbsolute(path) && !path.includes("\0") && resolve(path) === path;
}

type Inventory = Omit<WriterParticipationInput, "hosts">;

function projectScope(input: Inventory) {
  const roots = input.protectedWorkspaces.map(({ path }) => path);
  if (!roots.includes(input.currentPath) || !roots.every(canonical) || new Set(roots).size !== roots.length) return;
  const inside = (path: string) => roots.some((root) => root === sep || path === root || path.startsWith(root + sep));
  const local = new Set<string>();
  for (const { ref, cwd, parent, continuation } of input.snapshot.sessions) {
    const key = sessionKey(ref);
    const current = input.physicalDirectories.get(cwd);
    const start = input.startDirs.get(key);
    const initial = start === undefined ? undefined : input.physicalDirectories.get(start);
    if (!isAbsolute(cwd) || !canonical(current) || (start !== undefined && (!isAbsolute(start) || !canonical(initial)))) return;
    if (sameSession(ref, input.own) && (parent || continuation || current !== input.currentPath || cwd !== current)) return;
    if (inside(current) || (initial && inside(initial))) local.add(key);
  }
  return local;
}

function requiredWriters(input: Inventory, live: ReadonlyMap<string, string>, sources: ReadonlySet<string>) {
  const { holder, own, localJobs, activeRegistrations, documents, remoteDocuments } = input;
  if (!validHolder(holder)) return;
  const required = new Set([sessionKey(own), ...localJobs.map(sessionKey)]);
  for (const actor of activeRegistrations) {
    if (!actor.host || actor.host.trim() !== actor.host) return;
    if (sameHost(actor.host, holder.host)) required.add(sessionKey(actor.ref));
  }
  for (const key of required) if (!live.has(key)) return;

  const claims = documents.map(({ claim }) => claim.ref);
  for (const remote of remoteDocuments) {
    if (!validHolder(remote.holder)) return;
    if (sameHolder(remote.holder, holder)) claims.push(remote.document.claim.ref);
  }
  for (const ref of claims) {
    if (!sources.has(sourceKey(ref.source))) return;
    const key = sessionKey(ref);
    if (live.has(key)) required.add(key);
  }
  return required;
}

export function writerRequirements(input: Inventory, hosts: readonly { source: SourceRef }[]) {
  const { sessions, coverage } = input.snapshot;
  const sources = new Set(hosts.map(({ source }) => sourceKey(source)));
  if (hosts.length !== 2 || new Set(hosts.map(({ source }) => source.runtime)).size !== 2
    || coverage.length !== sources.size || new Set(coverage.map(({ source }) => sourceKey(source))).size !== sources.size
    || coverage.some((row) => row.state !== "complete" || !sources.has(sourceKey(row.source)))) return UNKNOWN;
  const live = new Map<string, string>();
  for (const { ref, cwd } of sessions) {
    const key = sessionKey(ref);
    if (!ref.id || ref.id !== ref.id.trim() || !sources.has(sourceKey(ref.source)) || live.has(key)) return UNKNOWN;
    live.set(key, cwd);
  }
  const local = projectScope(input);
  const required = requiredWriters(input, live, sources);
  if (!local || !required) return UNKNOWN;

  return { ok: true, live, local, required } as const;
}

// Never substitute this selection for the full occupancy snapshot or for writer-pair's package check.
export function writerParticipation(input: WriterParticipationInput): Result<ReadonlyMap<string, string>> {
  const { hosts } = input;
  const requirements = writerRequirements(input, hosts);
  if (!requirements.ok) return requirements;
  const { live, local, required } = requirements;
  const seen = new Set<string>();
  const participants = new Map<string, string>();
  for (const host of hosts) {
    if (host.state !== "complete" || host.cwd !== input.currentPath) return UNKNOWN;
    for (const { ref, cwd, loaded } of host.sessions) {
      const key = sessionKey(ref);
      if (!sameSource(ref.source, host.source) || live.get(key) !== cwd || seen.has(key)) return UNKNOWN;
      seen.add(key);
      if (!local.has(key) && !required.has(key)) continue;
      if (loaded === "not-participating" && !required.has(key)) continue;
      if (!Array.isArray(loaded) || loaded.length !== 1 || !loaded[0]) return RESTART;
      participants.set(key, cwd);
    }
  }
  for (const key of [...local, ...required]) if (!seen.has(key)) return RESTART;
  return { ok: true, value: participants };
}
