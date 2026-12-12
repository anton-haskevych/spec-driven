import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDir, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { HandoffRequest } from "../publish/managed-handoff";
import { RECORD_REF } from "../record/layout";
import { sameSession } from "../runtime/identity";
import { createExclusive, readIfPresent } from "./atomic-file";
import { inspectClaim, manageClaim, type ManagedClaimDeps } from "./managed";
import { matchingMirror } from "./managed-owner";
import { claimOriginKey, finishClaim, openClaimStore, sameMessage } from "./managed-store";
import { validClaimSha } from "./remote-documents";
import { claimRef } from "./remote-payload";

export interface ReleaseEvidence {
  request: HandoffRequest;
  main: string;
  board: string | null;
}

const missing = { ok: false, reason: "missing or changed handoff release evidence" } as const;
const changed = { ok: false, reason: "handoff ownership or publication changed, preserve the local reservation" } as const;

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function receiptPath(git: Git, request: HandoffRequest): Result<string> {
  return stateDir(git, "release-" + digest(JSON.stringify(request)) + ".json");
}

function intent(evidence: ReleaseEvidence, mirror: string): string {
  const { main, board } = evidence;
  return JSON.stringify({ schemaVersion: 1, main, board, mirror, checksum: digest(JSON.stringify([evidence.request, main, board, mirror])) });
}

function readIntent(file: string): string | undefined {
  if (!lstatSync(dirname(file)).isDirectory() || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) return;
  return readIfPresent(file);
}

export function readRelease(dir: string, request: HandoffRequest, runner: Runner): Result<ReleaseEvidence> {
  try {
    const path = receiptPath(gitAt(dir, runner), request);
    if (!path.ok) return path;
    const text = readIntent(path.value);
    const record = text && parseJson(text);
    if (!isRecord(record) || typeof record.mirror !== "string") return missing;
    const { main, board } = record;
    if (typeof main !== "string" || !validClaimSha(main) ||
      (board !== null && (typeof board !== "string" || !validClaimSha(board)))) return missing;
    const evidence = { request: structuredClone(request), main, board };
    return text === intent(evidence, record.mirror) ? { ok: true, value: evidence } : missing;
  } catch { return missing; }
}

function published(git: Git, { request, main, board }: ReleaseEvidence, absent: boolean): boolean {
  const { head, defaultBranch, expected: { local } } = request;
  const branch = local?.claim.branch;
  if (!branch || branch === defaultBranch || !validClaimSha(head) || !validClaimSha(main) ||
    (board !== null && !validClaimSha(board))) return false;
  const feature = "refs/heads/" + branch;
  const refs = ["HEAD", feature, RECORD_REF];
  if (absent) refs.push(claimRef(request.spec, request.phase));
  const result = git.out(["ls-remote", "--symref", "origin", ...refs], NETWORK);
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD", head + "\t" + feature];
  if (board) expected.push(board + "\t" + RECORD_REF);
  return result.ok && isDeepStrictEqual(result.value.split("\n").sort(), expected.sort());
}

function owner(dir: string, { spec, phase, expected }: HandoffRequest, claims: ManagedClaimDeps): boolean {
  const { local, remote, originKey } = expected;
  return !!local && !!remote && !!originKey && originKey === local.record.originKey && local.claim.workspace === dir &&
    [local, remote.document].every(({ claim }) => claim.spec === spec && claim.phase === phase) &&
    matchingMirror(local, remote, claims.holder) && sameSession(local.claim.ref, claims.own);
}

function release({ spec, phase, expected }: HandoffRequest) {
  return { spec, phase, expected, action: "release" } as const;
}

export async function releaseHandoff(dir: string, input: ReleaseEvidence, claims: ManagedClaimDeps): Promise<Result<"released">> {
  try {
    const evidence = structuredClone(input);
    const git = gitAt(dir, claims.runner);
    const held = claims.verifyLease();
    if (!held.ok) return held;
    const origin = claimOriginKey(git);
    if (!origin.ok || origin.value !== evidence.request.expected.originKey) return changed;
    const path = receiptPath(git, evidence.request);
    if (!path.ok) return path;
    if (!owner(dir, evidence.request, claims) || !published(git, evidence, false)) return changed;
    const file = path.value;
    let saved: string | undefined;
    const result = await manageClaim(dir, release(evidence.request), {
      ...claims,
      get own() { return claims.own; },
      get holder() { return claims.holder; },
      verifyLease() {
        const current = claims.verifyLease();
        if (!current.ok) return current;
        if (!owner(dir, evidence.request, claims)) return changed;
        return saved && readIntent(file) !== saved ? missing : current;
      },
    }, (mirror) => {
      if (!lstatSync(dirname(file)).isDirectory()) return missing;
      saved = intent(evidence, digest(mirror));
      createExclusive(file, saved, crypto.randomUUID());
      return readIntent(file) === saved ? { ok: true, value: true } : missing;
    });
    if (!result.ok) return result;
    return result.value === "released" ? { ok: true, value: "released" } : changed;
  } catch { return changed; }
}

export async function recoverRelease(dir: string, input: ReleaseEvidence, claims: ManagedClaimDeps): Promise<Result<"released">> {
  try {
    const evidence = structuredClone(input);
    const { request } = evidence;
    const { expected } = request;
    const { local, remote } = expected;
    const git = gitAt(dir, claims.runner);
    const path = receiptPath(git, request);
    if (!path.ok) return path;
    const recorded = readRelease(dir, request, claims.runner);
    if (!recorded.ok || recorded.value.main !== evidence.main || recorded.value.board !== evidence.board) return missing;
    if (!local || !remote || !owner(dir, request, claims) || !sameMessage(git, remote.sha, remote.document.record)) return changed;
    const target = release(request);
    const store = openClaimStore(git, target, expected, () => claims.verifyLease());
    if (!store.ok) return store;
    try {
      const { bytes } = store.value;
      if (!bytes) return missing;
      const receipt = intent(evidence, digest(bytes));
      if (readIntent(path.value) !== receipt) return missing;
      const fresh = await inspectClaim(dir, target, claims);
      if (!fresh.ok) return fresh;
      const { pair, actor, head } = fresh.value;
      if (pair.remote || pair.originKey !== expected.originKey || !isDeepStrictEqual(pair.local, local) ||
        actor.branch !== local.claim.branch || head !== request.head || !owner(dir, request, claims)) return changed;
      const verifyLease = (): Result<true> => {
        if (!published(git, evidence, true)) return changed;
        const lease = claims.verifyLease();
        if (!lease.ok) return lease;
        if (!owner(dir, request, claims) || readIntent(path.value) !== receipt) return changed;
        return { ok: true, value: true };
      };
      const finished = finishClaim({ ...store.value, verifyLease }, { kind: "released" });
      return finished.ok ? { ok: true, value: "released" } : finished;
    } finally { store.value.lock.release(); }
  } catch { return changed; }
}
