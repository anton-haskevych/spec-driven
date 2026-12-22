import { prClaimId } from "../claims/pr-claim";
import type { LaunchReleased, ReleasedLaunch } from "./launch-released";

// What a write command changes. A field is missing when it could not be worked out.
export type WriteCommand =
  | { kind: "phase"; spec: string; ids?: string[] }
  | { kind: "pr"; spec?: string; ids?: string[] }
  | { kind: "spec"; spec?: string }
  | { kind: "folder" };

// Work the caller holds now, never work that belongs to a closed launch.
export interface CurrentWork {
  spec: string;
  id: string;
  cwd: string;
}

// Claims name a PR group `pr-B` and launches name it `B`.
export function claimIdOf({ kind, id }: LaunchReleased["target"]): string {
  return (kind === "babysit" ? prClaimId(id) : id).toLowerCase();
}

const among = (ids: readonly string[], id: string) => ids.some(each => each.toLowerCase() === id.toLowerCase());

function closes(fact: LaunchReleased, command: WriteCommand, cwd: string): boolean {
  if (command.kind === "folder") return fact.cwd === cwd;
  if (command.spec !== undefined && command.spec !== fact.target.spec) return false;
  if (command.kind === "spec" || command.spec === undefined) return true;
  return !command.ids || among(command.ids, claimIdOf(fact.target));
}

// Newer work in the same place lets the command through. Without a known target, newer work in this folder does.
function holdsThere(command: WriteCommand, current: readonly CurrentWork[], cwd: string): boolean {
  if (command.kind === "folder" || command.spec === undefined) return current.some(work => work.cwd === cwd);
  const { spec } = command;
  const there = current.filter(work => work.spec === spec);
  if (command.kind === "spec") return there.length > 0;
  const { ids } = command;
  if (!ids) return there.some(work => work.cwd === cwd);
  return command.kind === "pr" && there.some(work => among(ids, work.id));
}

export function refusalFor(released: readonly ReleasedLaunch[], command: WriteCommand, current: readonly CurrentWork[], cwd: string): string | undefined {
  const damaged = released.find(launch => !launch.fact);
  if (damaged) return "Refused: this worker's launch was closed and its work may belong to someone else. Its record cannot be read ("
    + damaged.file + "). " + STOP;
  const closed = released.flatMap(({ fact }) => fact && closes(fact, command, cwd) ? [fact] : []);
  const [fact] = closed;
  if (!fact || holdsThere(command, current, cwd)) return;
  return "Refused: " + closedLaunch(fact) + " " + STOP;
}

const STOP = "Stop now and leave your files where they are.";

export function closedLaunch({ target: { kind, spec, id }, at }: LaunchReleased): string {
  return "this worker's launch on " + [spec, kind, id].join(" ") + " was closed at " + at.slice(0, 16).replace("T", " ")
    + " and the " + (kind === "babysit" ? "PR group" : "phase") + " may belong to someone else.";
}
