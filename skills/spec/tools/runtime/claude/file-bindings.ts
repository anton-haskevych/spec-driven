import { statSync } from "node:fs";
import type { ActiveHandoffAuthority } from "./paired-handoff";
import type { ClaudePickupAuthority } from "./paired-confirm";
import type { Confirmed } from "./paired-progress-entry";
import type { ClaudeAttempt } from "../codex/pre-send-recovery";

type Scope = Parameters<ActiveHandoffAuthority["authorize"]>[0];
type Evidence = Extract<Awaited<ReturnType<ClaudePickupAuthority["read"]>>, { ok: true }>["value"];

export function orientationBinding(evidence: Evidence, intent: string) {
  const { scope: { action, receipt: { selectionId, ...caller }, ...scope } } = evidence;
  const turn = evidence.kind === "orientation" ? evidence.turn : evidence.completed;
  const checkout = [caller.cwd, caller.common, caller.gitDir].map(path => {
    const { dev, ino } = statSync(path, { bigint: true });
    return String(dev) + ":" + ino;
  });
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([turn, caller, checkout, scope, intent]), "hex");
}

export function attempt(scope: Extract<Scope, { action: "handoff" }>, turn: string): ClaudeAttempt {
  const { selectionId, caller: { selectionId: current, ...caller }, retry, ...stable } = scope;
  return { turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify([caller, stable, turn]), "hex") };
}

export function notePin(scope: Scope, pickup: Confirmed, work: string, turn: string, source: "active" | "init") {
  // Active selection IDs change on every invocation, even within one confirmed process.
  const { selectionId, ...caller } = scope.caller;
  const selection = source === "active" ? [caller, pickup.scope.codex] : scope.selectionId;
  const binding = [scope.receipt.binding, scope.receipt.nonce, scope.orientation, selection,
    pickup.completed, pickup.turn, pickup.scope.receipt.selectionId, pickup.scope.request, pickup.scope.packDigest,
    work, turn, scope.path, scope.note];
  return JSON.stringify({ turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify(binding), "hex") });
}
