import { isDeepStrictEqual } from "node:util";
import { pickupPlan } from "../../commands/managed-pickup-plan";
import { openQuestionOn } from "../../questions/on-phase";
import { runInstalledCycle } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { readEntry } from "./managed-entry-intent";
import { bindNativeStep } from "./native-pickup";
import { savePeerSelection } from "./peer-selection-proof";

const blocked = { ok: false, reason: "Verify the selected execute skill, published phase and current ownership before starting." } as const;

export async function runNativeExecute(spec: string, phase: string, catalogs?: RestartCatalogs, source?: "witnessed") {
  const bound = await bindNativeStep(spec, phase, "question", "execute", catalogs, source);
  if (!bound.ok) return blocked;
  const { base, args, selection, holder, common, native, captured, input, unchanged, file } = bound.value;
  if (captured.originalTurn !== captured.selectionId || readEntry(file) !== undefined || readEntry(file + ".installed") !== undefined)
    return blocked;
  const board = await native.read();
  if (!board.ok) return blocked;
  const joined = board.value.plans.joined(spec);
  if (joined && openQuestionOn(joined, phase)) return blocked;
  const actor = { own: native.own, user: holder.user };
  const ongoing = pickupPlan(board.value, base.target, actor);
  const target = ongoing.ok ? base.target : { ...base.target, fresh: true as const };
  if (!ongoing.ok && (joined || !pickupPlan(board.value, target, actor).ok)) return blocked;
  const request = { ...base, target, action: "execute", args } as const;
  const result = await runInstalledCycle(request, {
    read: input.read, catalogs: bound.value.catalogs,
    async authorize(scope, signal) {
      if (!isDeepStrictEqual(scope, { selection, holder, common, request })
        || !(await captured.refresh(signal)).ok || !unchanged()) return blocked;
      return { ok: true, value: { scope, turn: captured.selectionId, approved: true, restarted: true } };
    },
  });
  if (result.ok && result.value.kind === "ready" && captured.peerBinding) {
    savePeerSelection({ cwd: base.cwd, target, generation: base.generation, ref: base.expectedOwn, installations: bound.value.installations,
      receipt: result.value.receipt, instance: { kind: "codex-entry", binding: captured.peerBinding } }, captured.selectionId);
  }
  return result;
}
