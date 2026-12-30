import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { SpecState } from "../core/spec-state";
import { readSessionSnapshot, type SessionReader } from "../runtime/read-sessions";
import type { ClaudeSource, SessionSnapshot, SourceRef } from "../runtime/sessions";
import { loadWorkspaces, type Workspace } from "../workspaces/list";
import type { ClaimDocument } from "./document";
import { claimDocumentsHere } from "./on-this-computer";
import type { RemoteClaimDocument } from "./remote-documents";
import { joinRemoteClaims, type RemoteClaimJoin } from "./remote-joins";
import type { Holder } from "./holder";
import { readRemoteClaimDocuments, type RemoteClaimReadDeps } from "./remote-read";
import { heldClaimsFromSnapshot } from "./snapshot-status";

export interface StoredRuntimeClaimDeps {
  runner: Runner;
  readers: readonly SessionReader[];
  legacySource?: ClaudeSource;
  localSources?: readonly SourceRef[];
  // `known`: what the hub has, in place of asking.
  remote?: RemoteClaimReadDeps & { holder: Holder; known?: Result<readonly RemoteClaimDocument[]> };
  // Whoever has them already.
  worktrees?: readonly Workspace[];
  readBaseStates(projectDir: string): Promise<Result<ReadonlyMap<string, SpecState>>>;
  now(): string;
}

export interface StoredRuntimeClaimPlan extends RemoteClaimJoin {
  // Keep raw evidence even when a takeover hides the local file or a mirror hides the remote row.
  documents: readonly ClaimDocument[];
  remoteDocuments?: readonly RemoteClaimDocument[];
  snapshot: SessionSnapshot;
  worktrees: readonly Workspace[];
  baseStates: ReadonlyMap<string, SpecState>;
}

export async function readStoredRuntimeClaims(projectDir: string, deps: StoredRuntimeClaimDeps): Promise<Result<StoredRuntimeClaimPlan>> {
  const git = gitAt(projectDir, deps.runner);
  const documents = claimDocumentsHere(git, deps.legacySource);
  if (!documents.ok) return documents;
  const worktrees = deps.worktrees ? { ok: true as const, value: deps.worktrees } : loadWorkspaces(git);
  if (!worktrees.ok) return worktrees;
  const base = await deps.readBaseStates(projectDir);
  if (!base.ok) return base;
  const localSources = documents.value.map(({ claim }) => claim.ref.source);
  const snapshot = await readSessionSnapshot(deps.readers, deps.now(), [...localSources, ...(deps.localSources ?? [])]);
  if (!snapshot.ok) return snapshot;
  const local = heldClaimsFromSnapshot(documents.value, {
    snapshot: snapshot.value, baseStates: base.value, worktrees: new Set(worktrees.value.map(({ path }) => path)),
  });
  const plan = { documents: documents.value, snapshot: snapshot.value, worktrees: worktrees.value, baseStates: base.value };
  if (!deps.remote) return { ok: true, value: { ...plan, local, remote: [] } };
  const fetched = deps.remote.known ?? await readRemoteClaimDocuments(projectDir, deps.remote);
  if (!fetched.ok) return fetched;
  const joined = joinRemoteClaims(local, fetched, deps.remote.holder);
  return joined.ok ? { ok: true, value: { ...plan, ...joined.value, remoteDocuments: fetched.value } } : joined;
}
