import type { ManagedInvocation } from "./managed-invocation";
import { runNativeUpdate } from "./native-update";
import { bindPhase, type PhaseBinding } from "./phase-binding";
import { phaseHandoff } from "./phase-handoff";
import { runPhasePickup } from "./phase-pickup";

const blocked = { ok: false, status: "blocked", reason: "Verify the joined phase and the original request." } as const;
const reconcile = { ok: false, status: "reconcile", reason: "Preserve the claim and verify registration and entry before retrying." } as const;

export async function dispatchPhase(argv: readonly string[], step: ManagedInvocation, port: PhaseBinding) {
  const { spec, phase, action } = step;
  if (spec !== port.target.spec || phase !== port.target.phase) return blocked;
  if (step.action === "update") return runNativeUpdate(step, undefined, port);
  if (step.action === "note" || step.action === "handoff" || step.action === "confirm-handoff") return phaseHandoff(step, port);
  if (action !== "resume" && action !== "confirm-resume" && action !== "execute") return blocked;
  const mode = action === "execute" ? action : "resume";
  const bound = await bindPhase(port, mode, true);
  if (!bound.ok) return blocked;
  const { base: { target, executionPath }, selection, holder, common, sessions, current, readHost } = bound.value;
  const request = { target, executionPath, action: action === "confirm-resume" ? "confirm" as const : action };
  const args = action === "confirm-resume" ? argv.slice(1) : argv;
  const result = await runPhasePickup(args, { selection, holder, common, request }, {
    ...port, current, native: sessions, readHost,
  });
  if (!result.ok) return action === "resume" ? blocked : reconcile;
  const { value } = result;
  if (value.kind === "orientation" && "question" in value && action === "resume") {
    const pack = [value.status, value.note].filter(Boolean).join("\n\n");
    return { ok: true, value: { kind: "orientation", pack, question: value.question } } as const;
  }
  if (value.kind !== "ready" || value.mode !== mode) return reconcile;
  return { ok: true, value: { kind: "working", pack: value.pack, plan: value.plan, selectedPhase: value.selectedPhase } } as const;
}
