import { dirname } from "node:path";
import { prClaimGroup } from "../claims/pr-claim";
import type { PhasePlaces } from "../claims/phase-places";
import { claimsDir } from "../claims/store";
import { gitAt } from "../core/git";
import { claimEvidence } from "../crew/claim-evidence";
import { bindClaim } from "../crew/claim-recovery";
import { recordPrClaim } from "../crew/claim-state";
import type { CrewDeps } from "../crew/deps";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { requestContinuation } from "../crew/pickup-evidence";
import type { WorkerReservation } from "../crew/worker-ownership";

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
