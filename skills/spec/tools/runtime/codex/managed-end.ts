import type { CloseVerdict } from "../../close/verdict";
import { finishHandoff, managedHandoff, reconcileHandoff, type HandoffRecovery, type HandoffRequest } from "../../commands/managed-handoff";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import type { Result } from "../../core/result";

export type EndRecovery = { generation: string; handoff: HandoffRecovery };
export type EndOperation = { generation: string } & (
  | { action: "handoff"; request: HandoffRequest }
  | { action: "reconcile-handoff" | "finish-handoff"; recovery: EndRecovery }
);

type Closed = Exclude<CloseVerdict, { kind: "blocked" }>;
type EndResult = (Result<Closed> | Awaited<ReturnType<typeof reconcileHandoff>>) & { recovery?: EndRecovery };

export function verifyEndGeneration(operation: EndOperation): Result<true> {
  const { generation } = operation;
  const expected = operation.action === "handoff" ? generation : operation.recovery?.generation;
  if (typeof generation !== "string" || !generation.trim() || generation !== generation.trim() || generation !== expected)
    return { ok: false, reason: "handoff requires the original writer generation" };
  return { ok: true, value: true };
}

export async function managedEnd(cwd: string, input: EndOperation, deps: OwnershipDeps): Promise<EndResult> {
  const operation = structuredClone(input);
  const checked = verifyEndGeneration(operation);
  if (!checked.ok) return checked;
  const { generation } = operation;
  if (operation.action !== "handoff") {
    const { recovery } = operation;
    const result = operation.action === "finish-handoff"
      ? await finishHandoff(cwd, recovery.handoff, deps)
      : await reconcileHandoff(cwd, recovery.handoff, deps);
    return result.ok ? result : { ...result, recovery };
  }

  let verdict: Closed | undefined;
  const first = await managedHandoff(cwd, operation.request, {
    ...deps,
    generation,
    get own() { return deps.own; },
    get holder() { return deps.holder; },
    async endSession(handoff) {
      const ended = await finishHandoff(cwd, handoff, deps);
      if (!ended.ok) return ended;
      verdict = ended.value;
      return { ok: true, value: true };
    },
  });
  if (!first.ok) {
    const { reason, recovery } = first;
    return recovery ? { ok: false, reason, recovery: { generation, handoff: recovery } } : { ok: false, reason };
  }
  return verdict ? { ok: true, value: verdict } : { ok: false, reason: "unverified handoff end" };
}
