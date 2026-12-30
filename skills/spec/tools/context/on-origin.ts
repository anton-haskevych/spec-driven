import { claimsOf } from "../claims/claim-store";
import { knownElsewhere } from "../claims/held";
import type { HeldClaim } from "../claims/rules";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import type { Hub } from "../hub/open";
import { inHub } from "../hub/open";
import type { Pin } from "../publish/snapshot";
import { HEADS, missingHere } from "../sync/fetch";
import { freshnessOf } from "../sync/freshness";
import { startLook, type StartLook } from "../sync/look-soon";
import { copiesHere, copiesIn, type CopyRef, type FoundCopy } from "../sync/read-copies";
import { remoteRefs } from "../sync/remote-refs";
import { projectHere } from "../workspaces/clone-hub";

// What others left on origin, for whoever opens a spec. It is what the last rounds saw, so nobody waits. What nobody asked for
// yet is told as that, and never as "nothing there".

export interface OnOrigin {
  // Of other computers.
  claims: readonly HeldClaim[];
  // They were read just now, so a phase without a claim is one that nobody has.
  isFresh: boolean;
  // Why nobody knows of any claim.
  problem?: string;
  branch(name: string): Pin;
  copies(spec: string, phases: readonly string[]): Copies;
}

// `missing`: they are on origin and not in this clone yet.
export interface Copies { found: Result<FoundCopy[]>; missing: readonly CopyRef[] }

export type ReadOrigin = (projectDir: string, now: Date) => OnOrigin;

// "Stopped" is said of a person, so it needs claims that are newer than this.
const FRESH_MS = 3 * 60_000;
const NOT_ASKED = "origin was not asked yet";

export const systemOriginReads = (runner: Runner, start: StartLook = startLook): ReadOrigin => (projectDir, now) => {
  const git = gitAt(projectDir, runner), here = projectHere(git);
  if (!here) return { claims: [], isFresh: true, branch: (name) => ({ ok: false, reason: `there is no origin for ${name}`, absent: true }), copies: () => ({ found: { ok: true, value: [] }, missing: [] }) };
  const seen = inHub((hub) => readSeen(hub, here.project));
  if (!seen.ok) return unread(seen.reason);
  const { claims, freshness, refs } = seen.value;
  const bring = (...branches: string[]) => void start(projectDir, { bring: branches });
  return {
    claims: knownElsewhere(claims),
    isFresh: !freshness.problem && now.getTime() - freshness.claims < FRESH_MS,
    ...(!freshness.claims && { problem: freshness.problem?.text ?? NOT_ASKED }),
    branch(name) {
      const tip = refs.tips.get(HEADS + name);
      if (!refs.readAt) return { ok: false, reason: NOT_ASKED };
      if (tip === undefined) return { ok: false, reason: `origin has no branch ${name}`, absent: true };
      if (!missingHere(git, [tip]).length) return { ok: true, value: tip };
      bring(name);
      return { ok: false, reason: "its newest commit is still on its way to this computer" };
    },
    copies(spec, phases) {
      if (!refs.readAt) return { found: { ok: false, reason: NOT_ASKED }, missing: [] };
      const listed = copiesIn(refs.tips, spec).filter(({ phase }) => phases.includes(phase)), absent = new Set(missingHere(git, listed.map(({ sha }) => sha)));
      if (absent.size) bring();
      return { found: { ok: true, value: copiesHere(git, listed.filter(({ sha }) => !absent.has(sha))) }, missing: listed.filter(({ sha }) => absent.has(sha)) };
    },
  };
};

function readSeen(hub: Hub, project: string) {
  const claims = claimsOf(hub, project), freshness = freshnessOf(hub, project), refs = remoteRefs(hub, project);
  if (!claims.ok) return claims;
  if (!freshness.ok) return freshness;
  return refs.ok ? { ok: true as const, value: { claims: claims.value, freshness: freshness.value, refs: refs.value } } : refs;
}

const unread = (reason: string): OnOrigin =>
  ({ claims: [], isFresh: false, problem: reason, branch: () => ({ ok: false, reason }), copies: () => ({ found: { ok: false, reason }, missing: [] }) });
