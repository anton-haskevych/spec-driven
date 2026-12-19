import { lstatSync, realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import { changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { writeAtomically } from "../../core/session-state";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sessionKey } from "../identity";
import type { SessionRef } from "../sessions";
import { fullCommit } from "./invocation";

// One pending transition per exclusive clone. No board records, claims or lease expiry.
export type Pickup = ({ schema: 1; mode?: never; phase: string } | { schema: 2; mode: "review"; phase?: never }) & {
  outgoing: string;
  spec: string;
  cwd: string;
  original: string;
  head: string;
  root: string;
  revision: string;
  idleChildren?: string[];
  successor?: string;
  reviewRoute?: string;
  publishedPlan?: string;
  // Missing means no reply. Null records a contradictory reply, which must never be recovered as a timeout.
  reviewAck?: string | null;
  reviewMessage?: string;
  reviewTurn?: string | null;
  orientation?: string;
};

export function pickupFile(cwd: string, runner: Runner): string {
  const common = gitCommonDir(gitAt(cwd, runner));
  if (!common.ok) throw Error(common.reason);
  return join(realpathSync(common.value), "spec-driven-pickup.json");
}

export function pinCheckout(pickup: Pickup, runner: Runner): Result<true> {
  const git = gitAt(pickup.cwd, runner);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const status = git.out(["--no-optional-locks", "status", "--porcelain", "--untracked-files=all"]);
  if (!head.ok || head.value !== pickup.head || !status.ok || status.value) {
    return { ok: false, reason: "local pickup requires the clean committed handoff at the exact supplied HEAD" };
  }
  return { ok: true, value: true };
}

function spent(file: string, ref: SessionRef): string {
  return file + "." + Bun.CryptoHasher.hash("sha256", sessionKey(ref), "hex");
}

export function retired(file: string, ref: SessionRef): boolean {
  return !!lstatSync(spent(file, ref), { throwIfNoEntry: false });
}

export function retiredPickup(file: string, ref: SessionRef): Pickup | undefined {
  const receipt = pendingPickup(spent(file, ref));
  return receipt?.outgoing === ref.id ? receipt : undefined;
}

export function pendingPickup(file: string): Pickup | undefined {
  if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("unsafe local pickup path");
  const text = readIfPresent(file);
  if (text === undefined) return;
  const p = parseJson(text);
  const action = isRecord(p) ? pickupAction(p) : undefined;
  if (!isRecord(p) || !action
    || !nonempty(p.outgoing) || !nonempty(p.spec)
    || !nonempty(p.cwd) || !nonempty(p.original) || !nonempty(p.head) || !fullCommit(p.head)
    || !nonempty(p.root) || !nonempty(p.revision)
    || (p.idleChildren !== undefined && (!Array.isArray(p.idleChildren) || !p.idleChildren.every(nonempty)))
    || (p.successor !== undefined && (!nonempty(p.successor) || p.successor === p.outgoing))
    || (p.publishedPlan !== undefined && (!p.reviewRoute || !nonempty(p.publishedPlan) || !fullCommit(p.publishedPlan)))
    || !validReviewDelivery(p)
    || (p.reviewTurn !== undefined && (p.schema !== 2 || !p.successor || (p.reviewTurn !== null && !nonempty(p.reviewTurn))
      || (p.orientation !== undefined && p.orientation !== p.reviewTurn)))
    || (p.orientation !== undefined && (!p.successor || !nonempty(p.orientation)))) {
    throw Error("invalid local pickup receipt; preserve the checkout and reconcile before continuing");
  }
  return {
    ...action, outgoing: p.outgoing, spec: p.spec, cwd: p.cwd, original: p.original,
    head: p.head, root: p.root, revision: p.revision, successor: p.successor, orientation: p.orientation,
    idleChildren: p.idleChildren, reviewTurn: p.reviewTurn,
    ...(p.publishedPlan !== undefined && { publishedPlan: p.publishedPlan }),
    ...(p.reviewRoute !== undefined && { reviewRoute: p.reviewRoute, reviewAck: p.reviewAck, reviewMessage: p.reviewMessage }),
  };
}

function validReviewDelivery(p: Record<string, unknown>): p is Record<string, unknown> & {
  reviewRoute?: string; reviewAck?: string | null; reviewMessage?: string;
} {
  if (p.reviewRoute === undefined) return p.reviewAck === undefined && p.reviewMessage === undefined;
  if (p.schema !== 2 || typeof p.reviewRoute !== "string" || !/^[a-f0-9]{64}$/.test(p.reviewRoute)) return false;
  if (p.reviewAck !== undefined && (!p.successor || p.reviewTurn === null || (p.reviewAck !== null && !nonempty(p.reviewAck)))) return false;
  if (!nonempty(p.reviewTurn)) return p.reviewMessage === undefined && p.orientation === undefined;
  return nonempty(p.reviewMessage) && (p.reviewAck === undefined || p.reviewAck === p.reviewTurn);
}

function pickupAction(p: Record<string, unknown>) {
  if (p.schema === 1 && nonempty(p.phase) && p.mode === undefined) return { schema: 1, phase: p.phase } as const;
  if (p.schema === 2 && p.mode === "review" && p.phase === undefined) return { schema: 2, mode: "review" } as const;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function reservePickup(file: string, pickup: Pickup): boolean {
  return createExclusive(file, JSON.stringify(pickup), crypto.randomUUID());
}

export function advanceLaunch(file: string, previous: Pickup, next: Pickup): boolean {
  return !!pendingPickup(file) && changeIfUnchanged(file, JSON.stringify(previous), JSON.stringify(next));
}

export function recordPickup(file: string, pickup: Pickup): void {
  writeAtomically(file, JSON.stringify(pickup));
}

// A confirmed successor can later hand off again. Its predecessor stays fenced, even if resumed.
export function completePickup(file: string, pickup: Pickup): void {
  renameSync(file, spent(file, { source: LOCAL_CODEX, id: pickup.outgoing }));
}

export async function serializePilotWrite<T>(file: string, run: () => Promise<Result<T>>): Promise<Result<T>> {
  const token = crypto.randomUUID();
  const lock = file + ".writer";
  if (!createExclusive(lock, token, token)) return { ok: false, reason: "another local pilot operation is pending; verify it before retrying" };
  try { return await run(); }
  finally { releaseWriter(lock, token); }
}

function releaseWriter(lock: string, token: string) {
  if (!removeIfUnchanged(lock, token)) throw Error("local pilot operation changed; reconcile before further writes");
}
