import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { manageClaim, type ManagedClaimDeps, type Reservation } from "../claims/managed";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import { readClaimDocuments } from "../claims/read-documents";
import { readOriginClaims, readRemoteClaimDocuments } from "../claims/remote-read";
import type { Runner } from "../core/run";
import type { SessionRef } from "../runtime/sessions";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { phaseState } from "./factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

export const target = { spec: "alpha", phase: "1" };
export const take = { ...target, action: "take" } as const;
export const releaseOf = (expected: Reservation) => ({ ...target, action: "release", expected } as const);
export const holder = { host: "laptop", user: "spec-tests" };
export const claimPath = ".git/spec-board/claims/alpha#1.json";

export async function preview(dir: string, deps: ManagedClaimDeps): Promise<Reservation> {
  const key = claimOriginKey(gitAt(dir, deps.runner));
  const read = await deps.read();
  if (!key.ok || !read.ok) throw Error("cannot read claim preview");
  return { originKey: key.value, local: read.value.documents[0], remote: read.value.remoteDocuments?.[0] };
}

export function observations(dir: string, own: SessionRef = claimant): RuntimeBoardInputs {
  const cwd = realpathSync(dir);
  const spec = specFixture("alpha", { phases: [phaseState({ id: "1" })] });
  const { sessions, claims, ownSessionId, ...base } = boardInputs([spec], { currentPath: cwd });
  return {
    ...base, snapshot: {
      sessions: [runtimeSession(own, { cwd })],
      coverage: [codexSource, claudeSource, otherCodexSource].map((source) => ({ source, state: "complete" })),
    },
    claims: [], documents: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set(), baseStates: base.states, local: [], remote: [],
    worktrees: [{ path: cwd, head: "a".repeat(40), branch: "main", locked: false, detached: false, prunable: false, isMain: true }],
  };
}

export function claimDeps(dir: string, runner: Runner, mirrored = true, own: SessionRef = claimant): ManagedClaimDeps {
  return {
    own, holder, runner, verifyLease: () => ({ ok: true, value: true }), now: () => NOW.toISOString(),
    read: async () => {
      const local = readClaimDocuments(join(dir, ".git/spec-board/claims"), claudeSource);
      if (!local.ok) return local;
      const inputs = { ...observations(dir, own), documents: local.value };
      if (!mirrored) return { ok: true, value: inputs };
      const head = gitAt(dir, runner).out(["rev-parse", "--verify", "HEAD"]);
      if (!head.ok) return head;
      inputs.worktrees = inputs.worktrees.map(tree => ({ ...tree, head: head.value }));
      const remote = await readRemoteClaimDocuments(dir, { read: readOriginClaims(runner), legacySource: () => claudeSource });
      return remote.ok ? { ok: true, value: { ...inputs, remoteDocuments: remote.value } } : remote;
    },
  };
}

export async function checkPublicationRace(dir: string, runner: Runner, tip: () => string, event: string) {
  const first = claimDeps(dir, runner);
  expect(await manageClaim(dir, take, first)).toEqual({ ok: true, value: "taken" });
  const release = releaseOf(await preview(dir, first));
  const original = tip();
  const file = join(dir, claimPath);
  const bytes = readFileSync(file, "utf8");
  const lock = `${file}.lock`;
  if (event === "existing lock") mkdirSync(lock);
  const deps = event === "resumed owner" ? claimDeps(dir, runner, true, { ...claimant, source: otherCodexSource }) : first;
  let calls = 0;
  let locked = false;
  const read: ManagedClaimDeps["read"] = async () => {
    const result = await deps.read();
    if (++calls !== 2 || !result.ok) return result;
    locked = existsSync(lock);
    const { snapshot, worktrees } = result.value;
    if (event === "resumed owner") snapshot.sessions = [...snapshot.sessions, runtimeSession(claimant, { cwd: dir })];
    if (event === "lost coverage") snapshot.coverage = [];
    if (event === "branch change") result.value.worktrees = worktrees.map((tree) => ({ ...tree, branch: "new" }));
    if (event === "changed holder") deps.holder = { ...holder, host: "another" };
    return result;
  };
  const result = await manageClaim(dir, deps === first ? release : take, { ...deps, read, get holder() { return deps.holder; } });
  expect(result.ok).toBe(false);
  expect(calls).toBe(event === "existing lock" ? 1 : 2);
  expect(locked).toBe(event !== "existing lock");
  expect(tip()).toBe(original);
  expect(readFileSync(file, "utf8")).toBe(bytes);
  if (event === "existing lock") rmdirSync(lock);
  expect(existsSync(lock)).toBe(false);
  expect(await manageClaim(dir, release, claimDeps(dir, runner))).toEqual({ ok: true, value: "released" });
}
