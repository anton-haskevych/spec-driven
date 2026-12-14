import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../claims/atomic-file";
import { planClaim } from "../claims/managed-owner";
import { inspectClaim } from "../claims/managed";
import { finishClaim, openClaimStore, publishClaim, sameMessage } from "../claims/managed-store";
import { claimFile, claimsDir } from "../claims/store";
import type { CloseVerdict } from "../close/verdict";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { verifyLocalRelease, type HandoffContext } from "./handoff-recovery";
import { claimDeps } from "./managed-handoff";
import type { OwnershipDeps } from "./managed-ownership";
import { available, exactRefs, inspectClose, keep, preparedEnd, type PublishedHandoff } from "./release-check";

export type Cleanup = { child: string | null; mirror: string };
type Question = { kind: "release-only"; finalAnswer: string };
type Released = { kind: "released"; head: string; board: string | null; main: string; verdict: Exclude<CloseVerdict, { kind: "blocked" }> };
export interface ReleaseDecision {
  helpers?: import("../workspaces/worker-roster").HelperReader;
  previous?: Cleanup;
  proposed?: Cleanup;
  current(): Promise<boolean>;
  intact(): boolean;
  decide(cleanup: Cleanup): Question | boolean;
  reserve(cleanup: Cleanup): boolean;
}

interface Run {
  ctx: HandoffContext;
  proof: PublishedHandoff;
  approval: ReleaseDecision;
}

function mirror(ctx: HandoffContext) {
  const dir = claimsDir(ctx.git);
  if (!dir.ok) return;
  const file = claimFile(dir.value, ctx.request.spec, ctx.request.phase);
  const info = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1n) return;
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([String(info.dev), String(info.ino), String(info.ctimeNs), readIfPresent(file)]), "hex");
}

async function inspect(run: Run, ended?: string | null) {
  const { ctx, proof, approval } = run;
  const { dir, claims, request: { spec, phase, expected } } = ctx;
  const closed = inspectClose(ctx, proof, ended === undefined ? proof.board : ended);
  if (!closed || !await approval.current()) return;
  const observed = await inspectClaim(dir, { action: "release", spec, phase }, {
    ...claims, async read() {
      const read = await claims.read();
      const helpers = approval.helpers ? await approval.helpers() : [];
      return read.ok && helpers && available(ctx, read.value, closed.scope, helpers) ? read : keep;
    },
  });
  if (!observed.ok || observed.value.pair.originKey !== expected.originKey) return;
  const { pair, actor, pending } = observed.value;
  const { local, remote } = pair;
  // An acknowledged remote deletion intentionally leaves the original mirror until readback.
  if (pending || (ended === undefined && !planClaim(pair, { action: "release", spec, phase, expected }, actor).ok)) return;
  if (ended === undefined ? !isDeepStrictEqual(pair, expected)
    : remote || (local && !isDeepStrictEqual(local, expected.local))) return;
  const guard = () => claims.verifyLease().ok && exactRefs(ctx, proof, closed.scope, ended) && approval.intact()
    ? { ok: true, value: true } as const : keep;
  if (guard().ok) return { local, guard, verdict: closed.verdict };
}

async function finish(run: Run, cleanup: Cleanup): Promise<Result<Released>> {
  const { ctx, proof } = run;
  const { child } = cleanup;
  const checked = await inspect(run, child);
  if (!checked || checked.local || !verifyLocalRelease(ctx).ok || !checked.guard().ok) return keep;
  return { ok: true, value: { kind: "released", head: ctx.request.head, main: proof.main, board: child, verdict: checked.verdict } };
}

async function mutate(run: Run, cleanup: Cleanup, guard: VerifyLease) {
  const { ctx, proof, approval } = run;
  const { git, request: { spec, phase, expected } } = ctx;
  const { child } = cleanup;
  const remote = expected.remote;
  if (!remote || !sameMessage(git, remote.sha, remote.document.record)) return keep;
  const held = () => guard().ok && mirror(ctx) === cleanup.mirror ? { ok: true, value: true } as const : keep;
  const store = openClaimStore(git, { action: "release", spec, phase, expected }, expected, held);
  if (!store.ok) return keep;
  try {
    const current = await inspect(run, approval.previous?.child);
    if (!current?.local || !held().ok) return keep;
    if (!approval.previous) {
      const sent = publishClaim(store.value, { kind: "released" }, () => {
        if (!approval.reserve(cleanup)) return keep;
        const end = proof.board && child ? { before: proof.board, after: child } : undefined;
        return { ok: true, value: { end } };
      });
      if (!sent.ok) return keep;
    }
    const after = await inspect(run, child);
    if (!after?.local || !await approval.current()) return keep;
    const verifyLease = () => after.guard().ok && mirror(ctx) === cleanup.mirror ? { ok: true, value: true } as const : keep;
    return finishClaim({ ...store.value, verifyLease }, { kind: "released" });
  } finally { store.value.lock.release(); }
}

async function operate(run: Run): Promise<Result<Released | Question>> {
  const { approval, proof, ctx } = run;
  const current = await inspect(run, approval.previous?.child);
  if (!current) return keep;
  const saved = approval.previous ?? approval.proposed;
  const child = preparedEnd(ctx, proof.board, saved?.child);
  if (child === undefined || !current.guard().ok) return keep;
  if (approval.previous && !current.local) return finish(run, approval.previous);
  const original = mirror(ctx);
  if (!original || (saved && saved.mirror !== original)) return keep;
  const cleanup = { child, mirror: original };
  if (!approval.previous) {
    const choice = approval.decide(cleanup);
    if (!choice) return keep;
    if (choice !== true) return { ok: true, value: choice };
  }
  const changed = await mutate(run, cleanup, current.guard);
  return changed.ok ? finish(run, cleanup) : keep;
}

export function releasePublished(dir: string, proof: PublishedHandoff, deps: OwnershipDeps, approval: ReleaseDecision) {
  const { request } = proof;
  return withWorkspaceLease(dir, deps.runner, async verify => {
    const claims = claimDeps(deps, verify, request);
    return operate({ ctx: { dir, request, git: gitAt(dir, deps.runner), claims }, proof, approval });
  });
}
