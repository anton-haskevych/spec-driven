import { dirname } from "node:path";
import { prClaimGroup } from "../claims/pr-claim";
import type { PhasePlaces, TabPlaces } from "../claims/phase-places";
import { claimsDir } from "../claims/store";
import { gitAt } from "../core/git";
import { claimEvidence } from "../crew/claim-evidence";
import { bindClaim } from "../crew/claim-recovery";
import { recordPrClaim } from "../crew/claim-state";
import type { CrewDeps } from "../crew/deps";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { requestContinuation } from "../crew/pickup-evidence";
import type { WorkerReservation } from "../crew/worker-ownership";
import { legacyClaudeRef } from "../sessions/own";

// The places in the old reservation files. It goes with them.
export function placesInFiles(root: string, deps: CrewDeps, worker?: WorkerReservation): PhasePlaces {
  const git = gitAt(root, deps.runner);
  let cancel: (() => Promise<boolean>) | undefined;
  return {
    async judge(claims) {
      const dir = claimsDir(git);
      return dir.ok ? claimEvidence(deps, dirname(dirname(dir.value)), claims) : new Map();
    },
    async enter({ spec, phase }) {
      if (prClaimGroup(phase)) return { ok: true, value: undefined };
      const slot = await startIndependent(root, deps, spec, phase, true);
      cancel = slot.ok ? slot.value?.cancel : undefined;
      return slot.ok ? { ok: true, value: undefined } : slot;
    },
    claimed({ spec, phase, session, cwd }, { record, sha }) {
      cancel = undefined;
      const dir = claimsDir(git);
      if (worker && sha) bindClaim(git, worker)?.(record, sha);
      if (dir.ok && prClaimGroup(phase)) recordPrClaim(dirname(dirname(dir.value)), { spec, phase, sessionId: session, workspace: cwd });
      return { ok: true, value: undefined };
    },
    leave: (_, spec, phases) => cancel ? cancel() : releaseIndependent(root, deps, spec, phases.filter((phase) => !prClaimGroup(phase))),
    passOn: ({ spec, phase, cwd }) => requestContinuation(cwd, spec, phase, deps),
  };
}

// Orca names the chat itself, so an id reserved here would refuse the chat its own claim.
export function tabsInFiles(root: string, deps: CrewDeps, namesItself: boolean): TabPlaces {
  return {
    async open(spec, phase) {
      const slot = await startIndependent(root, deps, spec, phase, false);
      if (!slot.ok || !slot.value) return slot.ok ? { ok: false, reason: "no place was reserved" } : slot;
      const { value } = slot;
      return { ok: true, value: {
        async placedIn(cwd) {
          if (namesItself) return await value.withdrawFor(cwd) ? { ok: true, value: {} } : { ok: false, reason: "checkout already reserved or changed" };
          const session = legacyClaudeRef(crypto.randomUUID());
          const bound = await value.bind(cwd, session);
          return bound.ok ? { ok: true, value: { session: session.id } } : bound;
        },
        async giveUp() { return await value.failedPlacement("") || undefined; },
      } };
    },
  };
}
