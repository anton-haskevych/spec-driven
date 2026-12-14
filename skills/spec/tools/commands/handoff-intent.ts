import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { decodeClaimRecord } from "../claims/document";
import type { ManagedClaimDeps } from "../claims/managed";
import { matchingMirror, validHolder } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { readRelease, releaseHandoff } from "../claims/release-recovery";
import { decodeRemoteClaimDocument, validClaimSha } from "../claims/remote-documents";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDir, type Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { HandoffRequest } from "../publish/managed-handoff";
import { sameSession, sameSource, sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import type { VerifyLease } from "../workspaces/coordination";
import type { HandoffContext, HandoffRecovery } from "./handoff-recovery";

type Actor = Pick<ManagedClaimDeps, "own" | "holder" | "runner">;
type Reader = Actor & { refreshSessions(): Promise<Result<SessionSnapshot>> };
type Target = { spec: string; phase: string; generation: string };
interface Scope extends Target {
  dir: string;
  branch: string;
  head: string;
  origin: string;
  file: string;
}

const missing = { ok: false, reason: "missing or changed handoff intent, preserve ownership and reconcile" } as const;

function intentFile(parent: string, target: Omit<Scope, "file">, { own, holder }: Actor) {
  const { generation, dir, origin, spec, phase, branch, head } = target;
  const key = JSON.stringify([sessionKey(own), holder.host, holder.user, generation, dir, origin, spec, phase, branch, head]);
  return join(parent, Bun.CryptoHasher.hash("sha256", key, "hex") + ".json");
}

function scopeAt(git: Git, dir: string, target: Target, actor: Actor): Result<Scope> {
  const { generation, spec, phase } = target;
  const { holder } = actor;
  if (!generation || generation.trim() !== generation || !spec || !phase || !validHolder(holder)) return missing;
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const state = stateDir(git, "handoff-intents");
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const origin = claimOriginKey(git);
  if (!root.ok || realpathSync(root.value) !== dir || !state.ok || !isAbsolute(state.value) ||
    !branch.ok || !branch.value.startsWith("refs/heads/") || !head.ok || !validClaimSha(head.value) ||
    !origin.ok || !origin.value) return missing;
  const scope = { generation, spec, phase, dir, branch: branch.value.slice("refs/heads/".length), head: head.value, origin: origin.value };
  return { ok: true, value: { ...scope, file: intentFile(state.value, scope, actor) } };
}

function matchesRequest(value: unknown, scope: Scope, { own, holder }: Actor): value is HandoffRequest {
  if (!isRecord(value) || !isRecord(value.expected) || !isRecord(value.plan)) return false;
  const { spec, phase, head, expected, plan, note, docs, defaultBranch } = value;
  if (spec !== scope.spec || phase !== scope.phase || head !== scope.head || expected.originKey !== scope.origin ||
    typeof defaultBranch !== "string" || !defaultBranch || defaultBranch === scope.branch ||
    (docs !== "main" && docs !== "branch") || (note !== null && (typeof note !== "string" || !note.trim())) ||
    (plan.kind !== "files" && !(plan.kind === "joined" && typeof plan.recordHead === "string" && validClaimSha(plan.recordHead)))) return false;
  const { local, remote } = expected;
  if (!isRecord(local) || !isRecord(remote) || !isRecord(remote.document) || typeof remote.sha !== "string") return false;
  const mirror = decodeClaimRecord(local.record);
  const source = decodeRemoteClaimDocument(JSON.stringify(remote.document.record), remote.sha);
  if (!mirror.ok || !source.ok || !isDeepStrictEqual(mirror.value, local) || !isDeepStrictEqual(source.value, remote) ||
    !matchingMirror(mirror.value, source.value, holder) || mirror.value.record.originKey !== scope.origin) return false;
  return [mirror.value.claim, source.value.document.claim].every(claim =>
    sameSession(claim.ref, own) && claim.workspace === scope.dir && claim.branch === scope.branch &&
    claim.spec === spec && claim.phase === phase);
}

function privateDirectory(file: string, create: boolean): boolean {
  const folder = dirname(file);
  const state = dirname(folder);
  if (!lstatSync(state).isDirectory() || realpathSync(state) !== state) return false;
  if (create) mkdirSync(folder, { mode: 0o700, recursive: true });
  const entry = lstatSync(folder);
  return entry.isDirectory() && (entry.mode & 0o077) === 0;
}

function read(file: string): string | undefined {
  if (!privateDirectory(file, false) || !lstatSync(file).isFile()) return;
  return readIfPresent(file);
}

function serialize(generation: string, request: HandoffRequest): string {
  return JSON.stringify({ schemaVersion: 1, generation, request });
}

export function rememberHandoff({ git, dir, claims, request }: HandoffContext, generation: string): Result<VerifyLease> {
  const scope = scopeAt(git, dir, { generation, spec: request.spec, phase: request.phase }, claims);
  if (!scope.ok || !matchesRequest(request, scope.value, claims)) return missing;
  const { file } = scope.value;
  const text = serialize(generation, request);
  const held = claims.verifyLease();
  if (!held.ok) return held;
  if (!privateDirectory(file, true)) return missing;
  createExclusive(file, text, crypto.randomUUID());
  const current = (): Result<true> => read(file) === text ? { ok: true, value: true } : missing;
  return current().ok ? { ok: true, value: current } : missing;
}

export async function releaseWithIntent(context: HandoffContext, recovery: HandoffRecovery, guard: VerifyLease, generation?: string) {
  try {
    const { dir, claims } = context;
    if (context.request !== recovery.request) return missing;
    const saved = generation === undefined ? undefined : rememberHandoff(context, generation);
    if (saved && !saved.ok) return saved;
    return await releaseHandoff(dir, recovery, {
      ...claims,
      get own() { return claims.own; },
      get holder() { return claims.holder; },
      verifyLease() {
        const verified = guard();
        return verified.ok && saved ? saved.value() : verified;
      },
    });
  } catch { return missing; }
}

export function publicationIntent(dir: string, target: Target, actor: Actor) {
  const git = gitAt(dir, actor.runner);
  const scope = scopeAt(git, dir, target, actor);
  if (!scope.ok) return;
  const text = read(scope.value.file);
  const intent = text && parseJson(text);
  if (!isRecord(intent) || !matchesRequest(intent.request, scope.value, actor)
    || text !== serialize(target.generation, intent.request)) return;
  const latest = scopeAt(git, dir, target, actor);
  if (latest.ok && latest.value.file === scope.value.file && read(scope.value.file) === text)
    return { file: scope.value.file, text, request: intent.request };
}

export function recordedHandoff(dir: string, target: Target, actor: Actor) {
  const intent = publicationIntent(dir, target, actor);
  if (!intent) return;
  const { file, text, request } = intent;
  const receipt = readRelease(dir, request, actor.runner);
  if (receipt.ok && publicationIntent(dir, target, actor)?.text === text) return { file, text, receipt };
}

export function archivedPredecessor(dir: string, target: Target, actor: Actor, head: string) {
  const git = gitAt(dir, actor.runner);
  const current = scopeAt(git, dir, target, actor);
  if (!current.ok || !validClaimSha(head) || current.value.head === head
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", head, current.value.head]).ok) return;
  const prior = { ...current.value, head };
  const file = intentFile(dirname(prior.file), prior, actor);
  const text = read(file);
  const row = text && parseJson(text);
  if (!isRecord(row) || !matchesRequest(row.request, prior, actor)
    || text !== serialize(target.generation, row.request)) return;
  const receipt = readRelease(dir, row.request, actor.runner);
  if (receipt.ok && read(file) === text) return { file, text, receipt };
}

export async function inspectHandoffIntent(dir: string, input: Target, reader: Reader): Promise<Result<HandoffRecovery>> {
  try {
    const target = structuredClone(input);
    const { own, holder } = structuredClone({ own: reader.own, holder: reader.holder });
    const fresh = await reader.refreshSessions();
    if (!fresh.ok) return fresh;
    const { coverage, sessions } = fresh.value;
    const sources = coverage.filter(entry => sameSource(entry.source, own.source));
    const live = sessions.filter(session => sameSession(session.ref, own));
    if (coverage.some(entry => entry.state === "unavailable") || sources.length !== 1 || sources[0]?.state !== "complete" ||
      live.length !== 1 || live[0]?.cwd !== dir || !sameSession(reader.own, own) || !isDeepStrictEqual(reader.holder, holder)) return missing;
    const saved = recordedHandoff(dir, target, { own, holder, runner: reader.runner });
    return saved && sameSession(reader.own, own) && isDeepStrictEqual(reader.holder, holder) ? saved.receipt : missing;
  } catch { return missing; }
}
