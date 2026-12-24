import { cloudLaunch } from "../../runtime/identity";

// What only a worker in Claude's cloud has.

// Why something of it came back to it. "moved": others pushed meanwhile. "notes": nobody can read what it wrote.
// "done": it said so too early. "key": a commit holds what looks like one.
export type ReturnReason = "moved" | "notes" | "done" | "conflict" | "key" | "doctor";

export interface Returned {
  about: ReturnReason;
  // The newest commit of its branch at that time.
  tip: string;
  // The digest of the message that says so. Without one, a person was asked or nobody was told.
  message?: string;
}

export interface CloudRun {
  // Its own branch, the only place it can push to. It names the launch.
  branch: string;
  // Claude's id for it, for messages and the link. Everybody else goes by Worker.session.
  session?: string;
  // The commit its branch was cut from.
  base?: string;
  // Its newest commit that is on the phase's branch, with its tasks ticked.
  carried?: string;
  returned?: readonly Returned[];
  // Of the last message it was sent. Numbers never start again: it takes one that it knows for something it did already.
  lastNumber?: number;
  // It left, and its branch was looked at for the last time.
  swept?: true;
  // A person wants it to end, whatever it does. What it pushes until then still counts.
  leaves?: { by: number; why: "stopped" | "back" };
}

// Which cloud run an id stands for, also when its row is gone.
export function cloudRun({ spec, target }: { spec: string; target: string }, session: string): CloudRun | undefined {
  const launch = cloudLaunch(session);
  return launch === undefined ? undefined : { branch: `cloud/${spec}-${target}-${launch}` };
}

export const withReturned = (cloud: CloudRun, back: Returned): CloudRun => ({ ...cloud, returned: [...cloud.returned ?? [], back] });
