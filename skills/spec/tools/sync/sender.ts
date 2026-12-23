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
  send(): Promise<Sent>;
  // Looks after claims whose push got no answer. Answers with why one is still open.
  settleClaims(): string | undefined;
  now(): number;
  pause(ms: number): Promise<void>;
}

// Sends a project's changes until none is left, then ends. The first one leaves at once.
export async function sendUntilNothingIsLeft({ hub, project, pid, send, settleClaims, now, pause }: SenderPorts, turn: Lease): Promise<void> {
  for (let failures = 0; keepsSending(hub, turn, pid, now());) {
    const sent = await send();
    failures = sent.kind === "problem" ? failures + 1 : 0;
    const open = settleClaims();
    if (sent.kind === "sent" || open !== undefined) await pause(BETWEEN_PUSHES_MS);
    if (leavesSending(hub, project, turn, now()) || failures === MOST_FAILURES) return;
    if (sent.kind === "problem") await pause(RETRY_MS);
  }
}
