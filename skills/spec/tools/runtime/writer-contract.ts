import { ExclusiveWriter } from "./exclusive-writer";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../claims/managed-store";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDir } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { VerifyLease } from "../workspaces/coordination";
import { sameSource } from "./identity";
import type { SessionRef, SourceRef } from "./sessions";
import { type CrewWriter, writerJobRefusal } from "./writer-state";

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

