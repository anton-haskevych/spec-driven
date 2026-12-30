import type { BasedOn } from "../../plan/ops/note-baseline";
import { cloudLaunch } from "../../runtime/identity";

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

// Something it waits for a person with. `sha` is the commit it is about.
export interface OpenQuestion {
  sha: string;
  // On the board it is found by who asked and when, because its id can still change. The crew's own have a number.
  on: { board: string } | { crew: number };
  // Of the message with the answer. It is sent again under the same one.
  answerNumber?: number;
  pending?: true;
}

// "stopped": nobody starts its phase again by itself. "back": a person wants the phase here. "silent": it stopped answering.
export interface Leaving {
  retry?: number;
  remoteEnded?: true;
  by: number;
  why: "stopped" | "back" | "silent";
  // For whoever goes on.
  notes?: readonly string[];
}

export const stopStatus = (leaves: Leaving) => leaves.remoteEnded ? "remote turn ended" : leaves.retry ? "cloud session busy, remote stop unconfirmed" : "remote stop unconfirmed";

export interface CloudRun {
  profile?: { home: string; source?: string };
  // Its own branch, the only place it can push to. It names the launch.
  branch: string;
  // Its crew chose it by itself, up to the number a person gave. Nobody named it.
  filled?: true;
  superseded?: true;
  interrupted?: "sender" | "workspace";
  retryOf?: string;
  // Native address, separate from the claim. A turn identifies one issued client, even on a retry.
  turn?: string;
  waitingFor?: string;
  resolvedAt?: number;
  session?: string;
  // The commit its branch was cut from.
  base?: string;
  // Its newest commit that is on the phase's branch, with its tasks ticked.
  carried?: string;
  // Integrated and confirmed. Its deletion lease still has to settle before the claim can leave.
  delivered?: string;
  returned?: readonly Returned[];
  // Of the last message it was sent. Numbers never start again: it takes one that it knows for something it did already.
  lastNumber?: number;
  // The tip before first possible delivery must outlive the message, even across a stop.
  boundaries?: Readonly<Record<number, string>>;
  question?: OpenQuestion;
  // By commit: the message that answered an earlier question of it. Another question took its place in `question`.
  answers?: Readonly<Record<string, number>>;
  // When it was written to once more after it had said nothing. The next silence is its last, unless it pushes.
  secondChanceAt?: number;
  // Its newest commit when it left, which is on its own branch only. The phase's note says so.
  stayed?: string;
  // Saved before they are written, so a tick that has to do it again says the same after the same note.
  lastWords?: LastWords;
  // It left, and its branch was looked at for the last time.
  swept?: true;
  // It is to end, whatever it does. What it pushes until then still counts.
  leaves?: Leaving;
}

// What the note of its phase is to say when it ends.
export interface LastWords {
  // The newest commit they are about.
  tip?: string;
  // Absent: it has nothing to say.
  text?: string;
  at: string;
  // The note that they were written after.
  basedOn?: BasedOn;
  isWritten?: true;
}

// Which cloud run an id stands for, also when its row is gone.
export function cloudRun({ spec, target }: { spec: string; target: string }, session: string, filled = false): CloudRun | undefined {
  const launch = cloudLaunch(session);
  return launch === undefined ? undefined : { branch: `cloud/${spec}-${target}-${launch}`, ...(filled && { filled }) };
}

// Only the newest question is kept, and what became of the one before it. An answer that is still pending never went out.
export function withQuestion(cloud: CloudRun, question: OpenQuestion): CloudRun {
  const { sha, answerNumber, pending } = cloud.question ?? {};
  return { ...cloud, question, ...(sha !== undefined && answerNumber !== undefined && !pending && { answers: { ...cloud.answers, [sha]: answerNumber } }) };
}

export const withReturned = (cloud: CloudRun, back: Returned): CloudRun => ({ ...cloud, returned: [...cloud.returned ?? [], back] });
