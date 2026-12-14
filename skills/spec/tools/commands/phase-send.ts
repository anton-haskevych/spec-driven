import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import type { Result } from "../core/result";
import { handoffScope, preparePublication, sendPublication, type Publication } from "../publish/managed-handoff";
import { publicationIntent, rememberHandoff } from "./handoff-intent";
import { registration, type HandoffContext } from "./handoff-recovery";
import { verifyClaim, verifyRefs } from "./managed-handoff";

type Intent = NonNullable<ReturnType<typeof publicationIntent>>;
export type Published = { kind: "published"; head: string; main: string; board: string | null; message: string };
export type Attempt = {
  file: string;
  text: string;
  current(intent: Intent): Promise<boolean>;
  rejected?(intent: Intent): void;
  rejectionMessage?: string;
};

const uncertain = { ok: false, reason: "Preserve the claim and approvals. Verify the original handoff and origin before continuing." } as const;

export function publicationState(ctx: HandoffContext, destination?: Publication) {
  const { git, dir, claims, request } = ctx;
  const heads = request.approvedHeads;
  if (!heads || !claims.verifyLease().ok) return;
  const scope = handoffScope(git, dir, request, new Date(claims.now()));
  if (!scope.ok) return;
  const stamp = registration(ctx);
  if (!stamp.ok || stamp.value.board !== heads.board || (request.plan.kind === "joined" && !stamp.value.registered)) return;
  const main = destination?.publish ?? heads.main;
  if (destination && (destination.main !== heads.main || !fullCommit(main))) return;
  if (!verifyRefs(ctx, scope.value, main, heads.board, destination ? "acknowledge" : "original").ok) return;
  return scope.value;
}

export function prepareSend(ctx: HandoffContext) {
  const scope = publicationState(ctx);
  if (!scope) return;
  const prepared = preparePublication(ctx.git, scope);
  if (!prepared.ok || prepared.value.main !== ctx.request.approvedHeads?.main) return;
  if (prepared.value.publish && (ctx.request.plan.kind !== "files" || ctx.request.docs !== "main")) return;
  return prepared.value;
}

export async function confirmPublished(ctx: HandoffContext, destination: Publication,
  current: () => Promise<boolean>): Promise<Result<Published>> {
  const { request: { head, approvedHeads }, git } = ctx;
  if (!approvedHeads || !(await verifyClaim(ctx)).ok || !await current()) return uncertain;
  const scope = publicationState(ctx, destination);
  if (!scope) return uncertain;
  const main = destination.publish ?? destination.main;
  if (scope.docs === "main" && !git.out(["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet",
    main, head, "--", ...scope.handoffFiles]).ok) return uncertain;
  return { ok: true, value: { kind: "published", head, main, board: approvedHeads.board,
    message: "Verified code and note on origin. The claim remains held." } };
}

export async function sendPhase(ctx: HandoffContext, generation: string, destination: Publication,
  attempt: Attempt): Promise<Result<Published>> {
  const { git, request, dir, claims } = ctx;
  const { spec, phase, head, approvedHeads } = request;
  if (!approvedHeads || !(await verifyClaim(ctx)).ok) return uncertain;
  const saved = rememberHandoff(ctx, generation);
  const intent = publicationIntent(dir, { spec, phase, generation }, claims);
  if (!saved.ok || !intent || !isDeepStrictEqual(intent.request, request)
    || !createExclusive(attempt.file, attempt.text, crypto.randomUUID())) return uncertain;
  const current = async () => await attempt.current(intent) && saved.value().ok;
  if (!await current()) return uncertain;
  const scope = publicationState(ctx);
  if (!scope) return uncertain;
  const sent = sendPublication(git, scope, head, destination, approvedHeads, request.plan);
  if (!sent.ok && sent.declined) {
    if (attempt.rejected && (await verifyClaim(ctx)).ok && await current() && publicationState(ctx)) {
      attempt.rejected(intent);
      return { ok: false, reason: attempt.rejectionMessage ?? "Origin rejected the publication. Keep the claim and request a new approval." };
    }
    return uncertain;
  }
  return confirmPublished(ctx, destination, current);
}
