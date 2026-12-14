import { isDeepStrictEqual } from "node:util";
import { stateDirIn } from "../../core/git";
import { pendingInteractiveLaunches, validRoot, type InteractiveRoot, type PendingInteractiveLaunch } from "../../launch/managed-terminal-state";
import { legacyClaudeRef } from "../../sessions/own";
import { digest, firstClaudeRequest, inviteFile } from "../claude/interactive-witness";
import { sameSession, sessionKey } from "../identity";
import type { SessionRef, SessionSnapshot } from "../sessions";
import { witnessedDelivery } from "./interactive-receiver";
import { pendingReceiver, readProofFile } from "./launch-witness";
import type { NativeWorkspace } from "./managed";

export type HeldReconciliation = { held: { spec: string; phase: string; host?: "codex" | "claude"; text: string } };
export type SelectedReconciliation =
  | { selection: "question" | "reply"; request: string }
  | { selection: "reply"; request: string; confirmed: { spec: string; phase: string } };
interface Context {
  own: SessionRef;
  common: string;
  initial: SessionSnapshot;
  initialClaudeProcesses: NativeWorkspace["claudeProcesses"];
}

async function terminalWitness(attempt: PendingInteractiveLaunch, context: Context) {
  const ref = legacyClaudeRef(attempt.id);
  const processPin = context.initialClaudeProcesses.get(sessionKey(ref));
  const path = inviteFile(context.common, attempt.id);
  const invitation = readProofFile(path);
  const witness = readProofFile(path + ".witness");
  if (!processPin || !invitation || !/^[a-f0-9]{64}$/.test(invitation) || !witness) return;
  const first = await firstClaudeRequest(attempt, AbortSignal.timeout(5000));
  if (!first || digest([invitation, first, processPin]) !== witness) return;
  return { root: { ref, firstTurn: first.firstTurn }, current: () =>
    readProofFile(path) === invitation && readProofFile(path + ".witness") === witness };
}

function codexWitness(attempt: PendingInteractiveLaunch, state: string) {
  const reservation = pendingReceiver(attempt.target.cwd);
  if (reservation?.state === state && isDeepStrictEqual(reservation.attempt, attempt)) return witnessedDelivery(reservation);
}

// This accounts for an occupied checkout. Only normal reconciliation can consume the ticket.
export class HeldReceiver {
  private constructor(readonly attempt: PendingInteractiveLaunch, readonly root: InteractiveRoot,
    private readonly state: string, private readonly proofCurrent: () => boolean) {}

  static async read(scope: HeldReconciliation | SelectedReconciliation, context: Context) {
    const state = stateDirIn(context.common);
    const rows = pendingInteractiveLaunches(state);
    if (!rows.ok) return;
    const pending = rows.value.filter(row => !row.observed);
    const [attempt] = pending;
    if (!attempt || pending.length !== 1) return;
    const { target } = attempt;
    const host = target.installation.source.runtime;
    if ("held" in scope) {
      const { spec, phase, host: override, text } = scope.held;
      if (text !== ["launch", "babysit", spec, phase, "hold", ...(override ? ["--host", override] : [])].join(" ")
        || target.mode !== "babysit" || !target.hold || target.spec !== spec || target.group !== phase
        || host !== (override ?? "codex")) return;
    } else {
      if (target.mode !== "execute") return;
      if ("confirmed" in scope && (host !== "codex" || target.spec !== scope.confirmed.spec
        || target.phase !== scope.confirmed.phase)) return;
    }
    const proof = host === "claude" ? await terminalWitness(attempt, context) : codexWitness(attempt, state);
    if (!proof || !validRoot(proof.root, target) || sameSession(proof.root.ref, context.own)
      || rows.value.some(row => row.observed && sameSession(row.observed.ref, proof.root.ref))) return;
    const receiver = new HeldReceiver(attempt, proof.root, state, proof.current);
    if (receiver.active(context.initial) && receiver.pending()) return receiver;
  }

  active(snapshot: SessionSnapshot) {
    const { ref } = this.root;
    const { cwd } = this.attempt.target;
    const matches = snapshot.sessions.filter(row => sameSession(row.ref, ref) || row.cwd === cwd);
    const [row] = matches;
    return matches.length === 1 && row && sameSession(row.ref, ref) && row.cwd === cwd
      && row.status === "busy" && !row.attention && !row.parent && !row.continuation;
  }

  pending() {
    const rows = pendingInteractiveLaunches(this.state);
    return rows.ok && isDeepStrictEqual(rows.value.filter(row => !row.observed), [this.attempt]) && this.proofCurrent();
  }

  current() {
    const rows = pendingInteractiveLaunches(this.state);
    if (!rows.ok) return false;
    if (rows.value.some(row => !row.observed)) return this.pending();
    // Successful leased observation consumes the Codex witness before the final host check.
    return rows.value.some(row => isDeepStrictEqual(row, { ...this.attempt, observed: this.root }));
  }
}

// Read-only receipt inspection cannot authorize a launch. A numbered pair can
// have one still-vacant reservation. The SDK lab supplies its original ticket.
export type Inspection =
  | { pair: readonly PendingInteractiveLaunch["target"][] }
  | { receipt: PendingInteractiveLaunch };

export type PendingReceiver = Pick<HeldReceiver, "attempt" | "active" | "pending"> & {
  root?: Pick<InteractiveRoot, "ref">;
};

export function inspectReservation(scope: Inspection, common: string): PendingReceiver | undefined {
  const state = stateDirIn(common);
  const read = () => pendingInteractiveLaunches(state);
  const initial = read();
  if (!initial.ok) return;
  const pending = initial.value.filter(row => !row.observed);
  const [attempt] = pending;
  if (!attempt || pending.length !== 1) return;
  const { target } = attempt;
  const runtime = target.installation.source.runtime;
  let ref: SessionRef | undefined;
  if ("pair" in scope) {
    if (runtime !== "codex" || target.mode !== "execute" || initial.value.length > 2
      || !isDeepStrictEqual(target, scope.pair[initial.value.length - 1])) return;
  } else {
    if (runtime !== "claude" || !isDeepStrictEqual(scope.receipt, attempt)) return;
    ref = legacyClaudeRef(attempt.id);
  }
  return {
    attempt, ...(ref && { root: { ref } }),
    pending: () => isDeepStrictEqual(read(), initial),
    active(snapshot) {
      const matches = snapshot.sessions.filter(row => row.cwd === target.cwd || (ref && sameSession(row.ref, ref)));
      if (!ref) return matches.length === 0;
      const [peer] = matches;
      return matches.length === 1 && peer && sameSession(peer.ref, ref) && peer.cwd === target.cwd
        && peer.status === "busy" && !peer.parent && !peer.continuation && !peer.attention;
    },
  };
}
