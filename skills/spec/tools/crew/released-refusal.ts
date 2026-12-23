import { prClaimId } from "../claims/pr-claim";
import { isoTimestamp } from "../core/schedule";
import type { Worker } from "./rules/crews";

// What a write command changes. A field is missing when it could not be worked out.
export type WriteCommand =
  | { kind: "phase"; spec: string; ids?: string[] }
  | { kind: "pr"; spec?: string; ids?: string[] }
  | { kind: "spec"; spec?: string }
  | { kind: "folder" };

// Work the caller holds now, never work it was on before its end.
export interface CurrentWork {
  spec: string;
  id: string;
  cwd: string;
}

// Claims name a PR group `pr-B` and launches name it `B`.
export function claimIdOf({ kind, target }: Pick<Worker, "kind" | "target">): string {
  return (kind === "babysit" ? prClaimId(target) : target).toLowerCase();
}

const among = (ids: readonly string[], id: string) => ids.some(each => each.toLowerCase() === id.toLowerCase());

function wasOn(ended: Worker, command: WriteCommand, cwd: string): boolean {
  if (command.kind === "folder") return ended.cwd === cwd;
  if (command.spec !== undefined && command.spec !== ended.spec) return false;
  if (command.kind === "spec" || command.spec === undefined) return true;
  return !command.ids || among(command.ids, claimIdOf(ended));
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

// The worker it was, whose end stands in the way of this command.
export function endInTheWay(ended: readonly Worker[], command: WriteCommand, current: readonly CurrentWork[], cwd: string): Worker | undefined {
  const last = ended.findLast((worker) => wasOn(worker, command, cwd));
  return last && !holdsThere(command, current, cwd) ? last : undefined;
}

export const refusedFor = (worker: Worker) => `Refused: ${describeClosed(worker)} Stop now and leave your files where they are.`;

export function describeClosed({ kind, title, leftAt }: Worker): string {
  const at = leftAt === undefined ? "" : " at " + isoTimestamp(new Date(leftAt)).slice(0, 16).replace("T", " ");
  return `this worker's launch on ${title} was closed${at} and the ${kind === "babysit" ? "PR group" : "phase"} may belong to someone else.`;
}
