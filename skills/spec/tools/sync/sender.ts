import type { Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { keepsSending, leavesSending } from "../record/sending-turn";
import type { Sent } from "./send";

// GitHub asks for at most six pushes a minute. What is saved in between leaves together.
const BETWEEN_PUSHES_MS = 10_000;
const RETRY_MS = 60_000;
// Counted, because a closed laptop uses up any time. After that the next command starts a new one.
const MOST_FAILURES = 30;

export interface SenderPorts {
  hub: Hub;
  project: string;
  pid: number;
  // The claims that were taken here. First, because others look for them before they start. Answers with why one is still open.
  sendClaims(goesOn: () => boolean): string | undefined;
  send(goesOn: () => boolean): Promise<Sent>;
  // Commits and edits that are only in a folder. `goesOn` says before each one whether this process still sends.
  sendWork(goesOn: () => boolean): Promise<Sent>;
  // Phases and session documents of sessions that closed. Last, because others must not see a phase as free before they see
  // what was done on it.
  giveBack(goesOn: () => boolean): Promise<Sent>;
  // Looks after claims whose push got no answer. Answers with why one is still open.
  settleClaims(): string | undefined;
  now(): number;
  pause(ms: number): Promise<void>;
}

// Sends a project's changes and unsaved work until nothing is left, gives back what closed sessions had, then ends. The first one leaves at once.
export async function sendUntilNothingIsLeft({ hub, project, pid, sendClaims, send, sendWork, giveBack, settleClaims, now, pause }: SenderPorts, turn: Lease): Promise<void> {
  const goesOn = () => keepsSending(hub, turn, pid, now());
  for (let failures = 0; goesOn();) {
    const unsent = sendClaims(goesOn);
    const sent = [await send(goesOn)];
    if (!goesOn()) return;
    const open = settleClaims() ?? unsent;
    sent.push(await sendWork(goesOn));
    if (!goesOn()) return;
    if (!sent.some(({ kind }) => kind === "problem")) sent.push(await giveBack(goesOn));
    const isStuck = sent.some(({ kind }) => kind === "problem"), isBlocked = sent.some(({ kind }) => kind === "blocked");
    // Without a change to send, only the open claim says that the remote doesn't answer.
    failures = isStuck || isBlocked || open !== undefined ? failures + 1 : 0;
    if (failures === MOST_FAILURES || !goesOn()) return;
    if (open !== undefined || isBlocked || sent.some(({ kind }) => kind === "sent")) await pause(BETWEEN_PUSHES_MS);
    if (leavesSending(hub, project, turn, now())) return;
    if (isStuck && goesOn()) await pause(RETRY_MS);
  }
}
