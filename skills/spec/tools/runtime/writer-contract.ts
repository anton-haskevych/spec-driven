import { ExclusiveWriter } from "./exclusive-writer";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive, removeIfUnchanged } from "../claims/atomic-file";
import { claimOriginKey } from "../claims/managed-store";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDir } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { VerifyLease } from "../workspaces/coordination";
import { sameSource } from "./identity";
import type { SessionRef, SessionSnapshot, SourceRef } from "./sessions";
import { type CrewWriter, unchangedWriterOrigin, writerClaimRefusal, writerJobRefusal, writerOriginEvidence, writerSessionRefusal } from "./writer-state";

interface Candidate {
  root: string;
  version: string;
  revision: string;
}

export interface WriterInstallation {
  source: SourceRef;
  candidate: Candidate;
}

export interface WriterContext {
  projectDir: string;
  runner: Runner;
  own: SessionRef;
  installations: readonly WriterInstallation[];
  inspectCandidate(root: string): Result<Candidate>;
  verifyLease: VerifyLease;
  crewWriter?: CrewWriter;
  exclusive?: ExclusiveWriter;
}

const RESTART = { ok: false, reason: "verify both current packages and restart older spec sessions before mixed use" } as const;
const CHANGED = { ok: false, reason: "writer contract missing or changed; preserve work and verify the current installation" } as const;
export const GENERATION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// The private candidate requires matching packaged bytes. Neither cache layout nor release number proves compatibility.
export function participants(ctx: WriterContext): Result<WriterInstallation[]> {
  const { installations, own } = ctx;
  const claude = installations.find((i) => i.source.runtime === "claude");
  const codex = installations.find((i) => i.source.runtime === "codex");
  if (installations.length !== 2 || !claude || !codex || !own.id || own.id.trim() !== own.id) return RESTART;
  const executing = installations.find((i) => sameSource(i.source, own.source));
  if (!executing || executing.candidate.root !== realpathSync(join(import.meta.dir, "../../../.."))) return RESTART;
  const result: WriterInstallation[] = [];
  for (const { source: { runtime, key }, candidate } of [claude, codex]) {
    const { root, version, revision } = candidate;
    if (!key || key !== key.trim() || !isAbsolute(root) || !version || !/^sha256:[a-f0-9]{64}$/.test(revision)
      || revision !== executing.candidate.revision || version !== executing.candidate.version) return RESTART;
    const observed = ctx.inspectCandidate(root);
    if (!observed.ok || !isDeepStrictEqual(observed.value, { root, version, revision })) return RESTART;
    result.push({ source: { runtime, key }, candidate: { root, version, revision } });
  }
  return { ok: true, value: result };
}

export interface WriterTransitionContext extends WriterContext {
  refreshSessions(): Promise<Result<SessionSnapshot>>;
}

interface Floor {
  dir: string;
  file: string;
  expected: string;
  generation: string;
  sources: SourceRef[];
  originKey?: string;
}

const UNVERIFIED = { ok: false, reason: "cannot verify writer state; preserve work and reconcile pending jobs" } as const;

function inspectFloor(ctx: WriterContext, mode: "activate" | "rollback" | "verify", requested?: string): Result<Floor> {
  const held = ctx.verifyLease();
  if (!held.ok) return held;
  const git = gitAt(ctx.projectDir, ctx.runner);
  const state = stateDir(git);
  if (!state.ok || !isAbsolute(state.value) || !lstatSync(state.value).isDirectory()) return CHANGED;
  const file = join(state.value, "writer-floor.json");
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (mode === "activate" ? entry : !entry?.isFile()) return CHANGED;
  const text = entry ? readFileSync(file, "utf8") : undefined;
  const floor = text && parseJson(text);
  const generation = mode === "activate" ? requested : isRecord(floor) && floor.generation;
  if (typeof generation !== "string" || !GENERATION.test(generation)
    || (requested !== undefined && requested !== generation)) return CHANGED;

  const origin = claimOriginKey(git);
  if (!origin.ok) return origin;
  const { exclusive } = ctx;
  if (exclusive && (mode !== "verify" || !text || generation !== exclusive.generation
    || !ExclusiveWriter.permits(exclusive, ctx, origin.value, state.value))) return CHANGED;
  const installations = exclusive ? { ok: true, value: exclusive.installations } as const : participants(ctx);
  if (!installations.ok) return installations;
  const expected = exclusive && text ? text
    : JSON.stringify({ schemaVersion: 1, generation, installations: installations.value, originKey: origin.value });
  if (text !== undefined && text !== expected) return CHANGED;
  const worker = ctx.crewWriter;
  if (worker && (mode !== "verify" || ctx.projectDir !== worker.handle.reservation.cwd
    || !isDeepStrictEqual(ctx.own, worker.handle.session)
    || state.value !== join(worker.handle.reservation.repository, "spec-board"))) return CHANGED;
  const job = writerJobRefusal(state.value, mode, worker);
  if (job) return { ok: false, reason: job };
  // A lost release reply can leave both claim stores empty before the receipt is reconciled.
  if (mode !== "verify" && readdirSync(state.value).some(name => name.startsWith("native-claim-")))
    return { ok: false, reason: "unresolved native claim receipt" };
  const lease = ctx.verifyLease();
  if (!lease.ok) return lease;
  if (entry && (!lstatSync(file).isFile() || readFileSync(file, "utf8") !== expected)) return CHANGED;
  const sources = installations.value.map(({ source }) => source);
  return { ok: true, value: { dir: state.value, file, expected, generation, sources, originKey: origin.value } };
}

async function transition(ctx: WriterTransitionContext, snapshot: SessionSnapshot, mode: "activate" | "rollback", generation: string): Promise<Result<string>> {
  try {
    const initial = inspectFloor(ctx, mode, generation);
    if (!initial.ok) return initial;
    const { file, dir, expected, sources, originKey } = initial.value;
    const git = gitAt(ctx.projectDir, ctx.runner);
    const evidence = { projectDir: ctx.projectDir, own: ctx.own, sources, snapshot, rollback: mode === "rollback" };
    const reason = writerSessionRefusal(git, evidence);
    if (reason) return { ok: false, reason };
    const remote = originKey ? writerOriginEvidence(git, evidence) : undefined;
    if (remote && !remote.ok) return remote;

    const held = ctx.verifyLease();
    if (!held.ok) return held;
    let fresh = await ctx.refreshSessions();
    if (!fresh.ok) return fresh;
    if (remote && evidence.rollback) {
      const busy = writerSessionRefusal(git, { ...evidence, snapshot: fresh.value });
      if (busy) return { ok: false, reason: busy };
      const checkRollbackOrigin = (): Result<true> => {
        const origin = claimOriginKey(git);
        if (!origin.ok || origin.value !== originKey || !ctx.verifyLease().ok) return CHANGED;
        return unchangedWriterOrigin(git, remote.value)
          ? { ok: true, value: true }
          : { ok: false, reason: "origin claims or board changed or unavailable" };
      };
      const beforeRefresh = checkRollbackOrigin();
      if (!beforeRefresh.ok) return beforeRefresh;
      fresh = await ctx.refreshSessions();
      if (!fresh.ok) return fresh;
      // A local lease cannot prevent another clone pushing between the last advertisement and floor removal.
      const afterRefresh = checkRollbackOrigin();
      if (!afterRefresh.ok) return afterRefresh;
    }
    const current = inspectFloor(ctx, mode, generation);
    if (!current.ok) return current;
    if (!isDeepStrictEqual(current.value, initial.value)) return CHANGED;
    const latest = { ...evidence, snapshot: fresh.value };
    const refusal = writerSessionRefusal(git, latest) ?? writerClaimRefusal(dir, latest, originKey);
    if (refusal) return { ok: false, reason: refusal };
    const lease = ctx.verifyLease();
    if (!lease.ok) return lease;
    if (mode === "activate") {
      if (!createExclusive(file, expected, generation)) return CHANGED;
    } else if (!lstatSync(file).isFile() || !removeIfUnchanged(file, expected)) return CHANGED;
    return { ok: true, value: generation };
  } catch { return UNVERIFIED; }
}

export async function activateWriter(ctx: WriterTransitionContext, snapshot: SessionSnapshot, restarted: boolean): Promise<Result<string>> {
  return restarted === true ? transition(ctx, snapshot, "activate", crypto.randomUUID()) : RESTART;
}

export function readWriterGeneration(ctx: WriterContext): Result<string> {
  try {
    const result = inspectFloor(ctx, "verify");
    return result.ok ? { ok: true, value: result.value.generation } : result;
  } catch { return UNVERIFIED; }
}

export function verifyWriter(ctx: WriterContext, generation: string): Result<true> {
  if (!generation) return CHANGED;
  const result = readWriterGeneration(ctx);
  if (!result.ok) return result;
  return result.value === generation ? { ok: true, value: true } : CHANGED;
}

export async function rollbackWriter(ctx: WriterTransitionContext, snapshot: SessionSnapshot, generation: string): Promise<Result<true>> {
  if (!generation) return CHANGED;
  const result = await transition(ctx, snapshot, "rollback", generation);
  return result.ok ? { ok: true, value: true } : result;
}
