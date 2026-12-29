import type { Action, Answer, Gate } from "../../core/run-action";
import type { Result } from "../../core/result";
import type { Liveness } from "../../runtime/liveness";
import type { StartRequest, WorkerHost } from "../../runtime/worker-host";
import { afterLook, afterStartOf, cancelled, type Rotation } from "../rules/rotation";
import { settleStart, startSession } from "./start-session";

// Starts a crew's next overseer and finds out what came of it. Its takeover is not in here: the new chat does that itself.

export interface RotatePorts {
  // The process that runs this.
  me: string;
  host: Pick<WorkerHost, "start" | "find">;
  request(rotation: Rotation): Promise<Result<StartRequest>>;
  // Whether that process and everything it started are gone.
  isGone(sender: string): boolean;
  look(rotation: Rotation & { session: string }): Promise<{ liveness: Liveness; stoppedAt?: string }>;
  // False once somebody else directs the crew, or nobody.
  counts(rotation: Rotation): boolean;
  now(): number;
}

const afterwards = (row: Rotation | undefined, reason: string): Answer<Rotation> => row ? { kind: "next", row } : { kind: "wait", reason };

export function rotate(ports: RotatePorts): Action<Rotation> {
  return (row) => {
    if (!ports.counts(row)) return undefined;
    const { session, start } = row;
    if (session !== undefined) return () => look(ports, { ...row, session });
    if (start) return () => lookUp(ports, row, start);
    return row.sender === ports.me ? (gate) => send(ports, row, gate) : async () => afterUnsent(ports, row);
  };
}

async function send({ host, request, now }: RotatePorts, row: Rotation, gate: Gate<Rotation>): Promise<Answer<Rotation>> {
  const message = await request(row);
  if (!message.ok) return { kind: "next", row: cancelled(row, message.reason) };
  let sent = row;
  const fate = await startSession(host, message.value, (start, issue) => {
    const saved: Rotation = { ...row, start };
    return gate(saved, () => {
      sent = saved;
      issue();
    });
  });
  return afterwards(afterStartOf(sent, fate, now()), "its start got no answer");
}

// This process looks only after its own start returned, so it is not in the middle of it either.
async function lookUp({ host, me, isGone, now }: RotatePorts, row: Rotation, start: NonNullable<Rotation["start"]>): Promise<Answer<Rotation>> {
  const fate = await settleStart(host, start, row.sender === me || isGone(row.sender), now);
  return afterwards(afterStartOf(row, fate, now()), "its start got no answer yet");
}

function afterUnsent({ isGone, now }: RotatePorts, row: Rotation): Answer<Rotation> {
  const fate = isGone(row.sender) ? { kind: "never", reason: "the process that starts it stopped before anything was sent" } as const
    : { kind: "outstanding", reason: "the process that starts it is still at work" } as const;
  return afterwards(afterStartOf(row, fate, now()), "another process starts it");
}

async function look({ look, now }: RotatePorts, row: Rotation & { session: string }): Promise<Answer<Rotation>> {
  const { liveness, stoppedAt } = await look(row);
  return afterwards(afterLook(row, liveness, now(), stoppedAt), "it has not taken the crew over yet");
}
