import { isDeepStrictEqual } from "node:util";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { validRoot, type PendingInteractiveLaunch } from "./managed-terminal-state";
import type { numberedApproval } from "./numbered-approval";
import { menuDigest } from "./numbered-choice";

type Confirmed = Extract<Awaited<ReturnType<typeof numberedApproval>>, { value: { kind: "confirmed" } }>;
export type PairProof = Confirmed["value"]["proof"];
type Attempt = {
  launch: PendingInteractiveLaunch;
  decision: string;
  witness?: { launch: PendingInteractiveLaunch; sender: string; decision: string; claim: string };
};
export interface PairObservation {
  actor: SessionRef;
  cwd: string;
  sender: string;
  preflight: string;
  capacity?: { limit: number; other: number };
  attempts: readonly Attempt[];
}

const blocked = { kind: "blocked", dispatch: false } as const;

export function numberedPairStatus(confirmed: PairProof, prior: PairObservation["attempts"] = []) {
  const approved = structuredClone(confirmed);
  const { actor, cwd, sender, preflight, targets, decisions } = approved;
  let retained = structuredClone(prior);
  return (input: PairObservation) => {
    const { capacity, attempts } = structuredClone(input);
    if (!menuDigest(sender) || !menuDigest(preflight) || !capacity
      || !Number.isSafeInteger(capacity.limit) || !Number.isSafeInteger(capacity.other)
      || capacity.other < 0 || capacity.limit - capacity.other < 2 || !sameSession(input.actor, actor)
      || input.cwd !== cwd || input.sender !== sender || input.preflight !== preflight
      || attempts.length > 2 || attempts.length < retained.length || decisions.length !== 2
      || !decisions.every(menuDigest) || decisions[0] === decisions[1]) return blocked;
    const ids = new Set<string>();
    const peers = new Set([actor.id]);
    for (const [i, attempt] of attempts.entries()) {
      const { launch, decision, witness } = attempt;
      const { target, id, observed } = launch;
      const row = targets[i];
      const prior = retained[i];
      if (!row || (i === 1 && !retained[0]?.witness) || !id || ids.has(id) || decision !== decisions[i] || !isDeepStrictEqual(target, row.target)
        || (prior && (prior.launch.id !== id || (prior.launch.observed && !isDeepStrictEqual(prior.launch.observed, observed))
          || (prior.witness && !isDeepStrictEqual(witness, prior.witness))))) return blocked;
      ids.add(id);
      if (observed && (!validRoot(observed, target) || peers.has(observed.ref.id))) return blocked;
      if (!observed || !witness) {
        if (witness !== undefined || i !== attempts.length - 1) return blocked;
        retained = attempts;
        return { kind: "reconcile", number: row.number, id, dispatch: false } as const;
      }
      if (witness.sender !== sender || witness.decision !== decision || !isDeepStrictEqual(witness.launch, launch)
        || !menuDigest(witness.claim) || attempts.slice(0, i).some(item => item.witness?.claim === witness.claim)) return blocked;
      peers.add(observed.ref.id);
    }
    retained = attempts;
    return { kind: "observed", verified: attempts.length, dispatch: false } as const;
  };
}
