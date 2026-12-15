import { lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import type { ClaimDocument } from "../../claims/document";
import { claimOriginKey } from "../../claims/managed-store";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDir } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSession } from "../identity";
import type { SessionSnapshot } from "../sessions";
import type { WriterContext } from "../writer-contract";
import { mirrorsMatch, readOwnedClaims, relocateMissingRoot, type Relocation, type RelocationProject } from "../writer-relocation";
import { installedPair } from "./ownership-entry";
import { discoverWriterPair, type WriterPairPort } from "./writer-pair";

const HOLD = { ok: false, reason: "cannot verify a single writer relocation; preserve the contract and reconcile active work" } as const;
const GENERATION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sources = [CLAUDE_CODE_SOURCE, LOCAL_CODEX];

export type RelocationPort = Required<Pick<WriterPairPort, "sessions" | "readHost">> & Pick<WriterPairPort, "readProject">
  & Partial<Pick<WriterContext, "inspectCandidate">>;

async function observe(project: RelocationProject, port: RelocationPort) {
  const { request: { cwd, own }, verifyLease } = project;
  let claims: readonly ClaimDocument[] | undefined;
  let latest: SessionSnapshot | undefined;
  function current(snapshot: SessionSnapshot) {
    const observed = readOwnedClaims(project, snapshot);
    if (!observed || !verifyLease().ok || !mirrorsMatch(project, observed)) return false;
    claims ??= observed;
    return isDeepStrictEqual(claims, observed) && verifyLease().ok;
  }
  const readProject = port.readProject?.bind(port);
  const pair = await discoverWriterPair(cwd, own.source.runtime, {
    readHost: port.readHost,
    inspectCandidate: port.inspectCandidate,
    readProject: readProject && (async (dir, ref, snapshot, signal) => {
      if (!current(snapshot)) return HOLD;
      const result = await readProject(dir, ref, snapshot, signal);
      return result.ok && current(snapshot) ? result : HOLD;
    }),
    async sessions(...args) {
      const native = await port.sessions(...args);
      if (!native.ok || !sameSession(native.value.own, own) || !verifyLease().ok) return HOLD;
      if (!current(native.value.initial)) return HOLD;
      const refreshSessions = async () => {
        const fresh = await native.value.refreshSessions();
        if (!fresh.ok || !sameSession(native.value.own, own) || !current(fresh.value)) return HOLD;
        latest = structuredClone(fresh.value);
        return fresh;
      };
      return { ok: true, value: { ...native.value, refreshSessions } };
    },
  });
  if (!pair.ok || !latest || !claims || !sameSession(pair.value.own, own) || !mirrorsMatch(project, claims) || !verifyLease().ok
    || !isDeepStrictEqual(claims, readOwnedClaims(project, latest))) return;
  return { pair: pair.value, claims };
}

async function verifiedMove(project: RelocationProject, port: RelocationPort, text: string) {
  const first = await observe(project, port);
  if (!first) return;
  const latest = await observe(project, port);
  if (!latest || !isDeepStrictEqual(first, latest)) return;
  const packages = installedPair(latest.pair, port.inspectCandidate);
  if (!packages.ok) return;
  return relocateMissingRoot(text, project.request.generation, packages.value, project.originKey);
}

export async function relocateWriter(input: Relocation, port: RelocationPort, runner: Runner): Promise<Result<true>> {
  try {
    const request = structuredClone(input);
    const { cwd, own, generation } = request;
    if (typeof generation !== "string" || !GENERATION.test(generation) || !isAbsolute(cwd)) return HOLD;
    return await withWorkspaceLease<true>(cwd, runner, async (verifyLease) => {
      const git = gitAt(cwd, runner);
      const state = stateDir(git);
      const origin = claimOriginKey(git);
      if (!state.ok || !origin.ok || !verifyLease().ok) return HOLD;
      const file = join(state.value, "writer-floor.json");
      if (!lstatSync(file).isFile()) return HOLD;
      const text = readFileSync(file, "utf8");
      const floor = parseJson(text);
      if (!isRecord(floor) || floor.generation !== generation || floor.originKey !== origin.value || floor.schemaVersion !== 1) return HOLD;
      const project = { git, dir: state.value, originKey: origin.value, request, verifyLease, sources };
      const next = await verifiedMove(project, port, text);
      if (!next) return HOLD;
      const latest = claimOriginKey(git);
      if (!latest.ok || latest.value !== origin.value || !verifyLease().ok || !lstatSync(file).isFile()
        || lstatSync(file + "." + process.pid, { throwIfNoEntry: false }) || !changeIfUnchanged(file, text, next)) return HOLD;
      return { ok: true, value: true };
    });
  } catch {
    return HOLD;
  }
}
