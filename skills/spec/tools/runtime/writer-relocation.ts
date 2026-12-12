import { lstatSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { ClaimDocument } from "../claims/document";
import { matchingMirror, validHolder } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { originClaimListing } from "../claims/origin-claims";
import { readClaimDocuments } from "../claims/read-documents";
import { readHolder } from "../claims/remote";
import { CLAIM_REFS, sameHolder } from "../claims/remote-payload";
import { decodeOriginClaimListing } from "../claims/remote-read";
import { isRecord } from "../core/frontmatter";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import type { VerifyLease } from "../workspaces/coordination";
import { sameSession } from "./identity";
import type { SessionRef, SessionSnapshot, SourceRef } from "./sessions";
import type { WriterInstallation } from "./writer-contract";
import { writerClaimRefusal, writerJobRefusal, writerSessionRefusal } from "./writer-state";

export interface Relocation {
  cwd: string;
  own: SessionRef;
  generation: string;
}

export function relocateMissingRoot(text: string, generation: string, installations: WriterInstallation[], originKey?: string) {
  const floor = parseJson(text);
  if (!isRecord(floor) || !Array.isArray(floor.installations)) return;
  const prior = structuredClone(installations);
  let changed = 0;
  for (const [index, { candidate }] of prior.entries()) {
    const entry = floor.installations[index];
    if (!isRecord(entry) || !isRecord(entry.candidate)) return;
    const root = entry.candidate.root;
    if (root === candidate.root) continue;
    if (typeof root !== "string" || !isAbsolute(root) || resolve(root) !== root
      || lstatSync(root, { throwIfNoEntry: false })) return;
    candidate.root = root;
    changed++;
  }
  const encode = (installations: WriterInstallation[]) => JSON.stringify({ schemaVersion: 1, generation, installations, originKey });
  if (changed === 1 && encode(prior) === text) return encode(installations);
}

export interface RelocationProject {
  sources: readonly SourceRef[];
  git: Git;
  dir: string;
  originKey?: string;
  request: Relocation;
  verifyLease: VerifyLease;
}

export function readOwnedClaims(project: RelocationProject, snapshot: SessionSnapshot) {
  const { git, dir, originKey, sources, request: { own, cwd } } = project;
  const evidence = { own, sources, projectDir: cwd, snapshot, rollback: false };
  if (writerSessionRefusal(git, evidence) || writerJobRefusal(dir, "activate") || writerClaimRefusal(dir, evidence, originKey)) return;
  const local = readClaimDocuments(join(dir, "claims"));
  if (!local.ok) return;
  const holder = readHolder(git, hostname());
  for (const { claim, record } of local.value) {
    if (!sameSession(claim.ref, own) || claim.workspace !== cwd || !validHolder(record.holder) || !sameHolder(record.holder, holder)
      || typeof record.claimGeneration !== "string" || !record.claimGeneration || record.claimGeneration.trim() !== record.claimGeneration
      || record.originKey !== originKey) return;
  }
  return local.value;
}

export function mirrorsMatch(project: RelocationProject, documents: readonly ClaimDocument[]) {
  const { git, originKey } = project;
  const current = claimOriginKey(git);
  if (!current.ok || current.value !== originKey || !project.verifyLease().ok) return false;
  if (!originKey) return true;
  const listed = originClaimListing(git, { remote: "origin", refs: CLAIM_REFS });
  if (!listed.ok) return false;
  const remote = decodeOriginClaimListing(listed.value, () => undefined);
  if (!remote.ok || remote.value.length !== documents.length) return false;
  const holder = readHolder(git, hostname());
  return documents.every((local) => remote.value.some((row) => {
    const { spec, phase } = row.document.claim;
    return spec === local.claim.spec && phase === local.claim.phase && matchingMirror(local, row, holder)
      && row.document.record.originClaimSha === undefined && row.document.record.originKey === undefined;
  }));
}
