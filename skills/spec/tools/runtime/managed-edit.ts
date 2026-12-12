import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { previewClaim, type ManagedClaimDeps, type Reservation } from "../claims/managed";
import { matchingMirror } from "../claims/managed-owner";
import { sameHolder } from "../claims/remote-payload";
import { finishClaim, openClaimStore, publishClaim } from "../claims/managed-store";
import { pendingBoardChange } from "../close/board";
import { readyPlan, type PickupTarget } from "../commands/managed-pickup-plan";
import { gitAt } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import type { Result } from "../core/result";
import { recordViewOf } from "../record/read";
import { withWorkspaceLease } from "../workspaces/coordination";
import { sameSession } from "./identity";
import { editCheckout, editRegistration, editRefs, type EditEffect, type Registration } from "./managed-edit-checks";
import { verifyWriter, type WriterContext } from "./writer-contract";
import { writerSessionRefusal } from "./writer-state";

export { fileHandoffNote, type EditEffect } from "./managed-edit-checks";

export type EditDeps = Omit<ManagedClaimDeps, "verifyLease"> & Pick<WriterContext, "installations" | "inspectCandidate">;
interface EditProof {
  registration: Registration;
  matchesClaim(expected: Reservation): boolean;
  matchesPickup(pointer: string, entry: string, note?: string): boolean;
}
const changed = { ok: false, reason: "shared edit evidence changed, preserve local work and reconcile this session's handoff" } as const;

export async function withManagedEdit(
  cwd: string, op: { target: PickupTarget; generation: string }, entry: EditProof, deps: EditDeps,
  currentEntry: () => boolean, effect: EditEffect,
  heldCompletion?: Parameters<typeof readyPlan>[3],
): Promise<Result<true>> {
  try {
    const { target, generation } = op;
    const { spec, phase } = target;
    const { runner, inspectCandidate } = deps;
    const { own, holder, installations } = structuredClone({ own: deps.own, holder: deps.holder, installations: deps.installations });
    const git = gitAt(cwd, runner);
    return await withWorkspaceLease<true>(cwd, runner, async (verifyLease) => {
      const writer = { projectDir: cwd, runner, own, installations, inspectCandidate, verifyLease };
      const verify = () => currentEntry() ? verifyWriter(writer, generation) : changed;
      const active = verify();
      if (!active.ok) return active;
      const read = await deps.read();
      if (!read.ok) return read;
      const inputs = read.value;
      const sources = installations.map(({ source }) => source);
      const reason = writerSessionRefusal(git, { projectDir: cwd, own, sources, snapshot: inputs.snapshot, rollback: false });
      if (reason) return { ok: false, reason };
      const preview = await previewClaim(cwd, { action: "release", spec, phase }, {
        runner, own, holder, verifyLease: verify, read: async () => read, now: () => deps.now(),
      });
      if (!preview.ok) return preview;
      const expected = preview.value;
      const { local, remote } = expected;
      if (!local || !remote || !matchingMirror(local, remote, holder) || !entry.matchesClaim(expected)
        || !sameSession(own, local.claim.ref) || local.claim.workspace !== cwd || local.claim.branch !== target.branch
        || holder.host !== hostname()) return changed;
      const store = openClaimStore(git, { action: "take", spec, phase }, expected, verify);
      if (!store.ok) return store;
      try {
        const held = { kind: "already-yours" } as const;
        const checked = publishClaim(store.value, held);
        if (!checked.ok) return checked;
        const head = inputs.worktrees.find((tree) => tree.path === cwd)?.head;
        if (!head || !editRefs(git, inputs, target, head)) return changed;
        const owner = finishClaim(store.value, held, checked.value);
        if (!owner.ok) return owner;
        const view = recordViewOf(inputs.plans.record);
        if (!editCheckout(git, cwd, target, head, inputs, holder)
          || !editRegistration(git, cwd, target, own, holder, entry.registration, view)) return changed;
        const documents = inputs.documents.filter((doc) => !isDeepStrictEqual(doc, expected.local));
        const remoteDocuments = inputs.remoteDocuments?.filter((doc) => !isDeepStrictEqual(doc, expected.remote));
        if (documents.some(({ claim }) => sameSession(claim.ref, own)) ||
          remoteDocuments?.some((row) => sameHolder(row.holder, holder) && sameSession(row.document.claim.ref, own))) return changed;
        const plan = readyPlan({ ...inputs, documents, remoteDocuments }, { ...target, head }, { own, user: holder.user }, heldCompletion);
        if (!plan.ok) return plan;
        const { state, phase: current } = plan.value;
        const previous = state.inFlight?.find((row) => row.file === phaseInFlightFile(phase))?.text;
        if (!current.entry || !entry.matchesPickup(current.pointer, current.entry, previous)) return changed;
        const final = verify();
        if (!final.ok) return final;
        const pending = pendingBoardChange(git, spec, view);
        if (!pending.ok) return pending;
        if (pending.value || !verifyLease().ok || !store.value.lock.current()) return changed;
        return effect({ folder: state.spec, phase, joined: inputs.plans.isJoined(spec), previous });
      } finally {
        store.value.lock.release();
      }
    });
  } catch { return changed; }
}
