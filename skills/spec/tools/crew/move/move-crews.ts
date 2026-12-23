import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { bookkeeping } from "../../hub/change";
import { read } from "../../hub/open";
import type { CloneFolder, NotMoved } from "../project-crews";
import { nameOf, type Worker } from "../rules/crews";
import { lookInFiles, moveClone, notUnderstood, wasMoved, type Moved, type MovePorts } from "./move-clone";
import { isPutAway, keep, KEPT, oldCrewFiles, STILL_IN_FILES } from "./old-folder";

// The move for the whole computer. The six slots are shared, so a start waits for every clone. Everything else only looks
// at its own.

export interface MachinePorts extends MovePorts {
  // Holds `crew/`, the folder all clones shared before the hub.
  machineFolder: string;
  cloneAt(commonDir: string): CloneFolder;
}

const MEMBERS = "crew-members.json", QUEUE = "slot-queue.json";

// Without these two no older version starts a worker any more, in any clone. Its running workers can still finish, so
// waiting for them always ends.
export function stopOlderStarts({ hub, machineFolder, cloneAt }: Pick<MachinePorts, "hub" | "machineFolder" | "cloneAt">, own: string): Result<void> {
  const path = join(machineFolder, "crew", MEMBERS);
  const members = parseJson(existsSync(path) ? readFileSync(path, "utf8") : "");
  const listed = isRecord(members) && Array.isArray(members.repositories) ? members.repositories.filter((each) => typeof each === "string") : [];
  for (const commonDir of new Set([own, ...listed])) {
    if (!existsSync(commonDir)) continue;
    const known = bookkeeping.rememberClone(hub, cloneAt(commonDir));
    if (!known.ok) return known;
  }
  for (const name of [MEMBERS, QUEUE]) keep(machineFolder, join("crew", name), name);
  return { ok: true, value: undefined };
}

// Which of a person's Claude folders the older version worked with. The file is put away before anything moves.
function homeOfOlderCrews(machineFolder: string): string | undefined {
  const path = ["crew", KEPT].map((folder) => join(machineFolder, folder, MEMBERS)).find(existsSync);
  const members = parseJson(path === undefined ? "" : readFileSync(path, "utf8"));
  return isRecord(members) && typeof members.claudeHome === "string" ? members.claudeHome : undefined;
}

// Whether there is nothing left to do, so a command doesn't have to ask Git about it.
export function isAllMoved({ hub, machineFolder }: Pick<MachinePorts, "hub" | "machineFolder">, own: string, which: "own clone" | "every clone"): boolean {
  if ([MEMBERS, QUEUE].some((name) => existsSync(join(machineFolder, "crew", name)))) return false;
  const moved = wasMoved(hub, own);
  if (!moved.ok || !moved.value || !isPutAway(own)) return false;
  if (which === "own clone") return true;
  const left = read(hub, (db) => db.query<{ commonDir: string }, []>(
    "SELECT common_dir AS commonDir FROM clones WHERE common_dir NOT IN (SELECT common_dir FROM moves WHERE move = 'crew')").all());
  return left.ok && !left.value.some(({ commonDir }) => existsSync(commonDir));
}

export interface MoveReport {
  // What a person should read.
  lines: string[];
  // Why no new worker can start yet.
  heldUp?: string;
  // Set when the crews of the clone that asks are still in their files.
  notMoved?: NotMoved;
}

interface CloneRow { commonDir: string; project: string; mainDir: string }

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export async function moveCrews(ports: MachinePorts, own: string, which: "own clone" | "every clone"): Promise<Result<MoveReport>> {
  const stopped = stopOlderStarts(ports, own);
  if (!stopped.ok) return stopped;
  const clones = read(ports.hub, (db) => db.query<CloneRow, []>("SELECT common_dir AS commonDir, project, main_dir AS mainDir FROM clones ORDER BY common_dir").all());
  if (!clones.ok) return clones;
  const claudeHome = homeOfOlderCrews(ports.machineFolder);
  const lines: string[] = [], heldUp: string[] = [];
  let notMoved: NotMoved | undefined;
  // Nobody can work in a folder that is gone, so it holds nothing up.
  for (const clone of clones.value.filter(({ commonDir }) => (which === "every clone" || commonDir === own) && existsSync(commonDir))) {
    const isOwn = clone.commonDir === own;
    // What is broken in one clone stops no other.
    const moved = await moveClone(clone, { ...ports, claudeHome }).catch((error: unknown) => ({ ok: false, reason: message(error) } as const));
    const report = !moved.ok ? { why: `The crews in ${clone.mainDir} can't be moved to the hub yet: ${moved.reason}.`, waits: false }
      : moved.value.kind === "waits" ? { why: waiting(moved.value.running, isOwn ? "here" : "in " + clone.mainDir), waits: true } : told(moved.value, isOwn ? undefined : clone.mainDir);
    if (Array.isArray(report)) {
      lines.push(...report);
      continue;
    }
    const { why, waits } = report;
    if (isOwn) notMoved = report;
    // Of the others only one that has workers for sure takes slots away.
    if (isOwn || waits) heldUp.push(why);
    else lines.push(why);
  }
  return { ok: true, value: { lines, ...(heldUp.length && { heldUp: heldUp.join("\n") }), ...(notMoved && { notMoved }) } };
}

// For whoever only looks. Nothing is moved, put away or written.
export async function stillInFiles(ports: MachinePorts, own: string): Promise<NotMoved | undefined> {
  const moved = wasMoved(ports.hub, own);
  if (moved.ok && moved.value) return undefined;
  try {
    if (!oldCrewFiles(own).size) return undefined;
    const { running } = await lookInFiles({ commonDir: own, project: "" }, { ...ports, claudeHome: homeOfOlderCrews(ports.machineFolder) });
    return running.length ? { why: waiting(running, "here"), waits: true } : { why: STILL_IN_FILES, waits: false };
  } catch (error) {
    return { why: `The old files of the crews here can't be read: ${message(error)}.`, waits: false };
  }
}

const waiting = (running: readonly string[], where: string) => running.length === 1
  ? `1 worker of the older version still runs ${where}: ${running[0]}. New workers start when it is finished.`
  : `${running.length} workers of the older version still run ${where}: ${running.join(", ")}. New workers start when they are finished.`;

function told(moved: Exclude<Moved, { kind: "waits" }>, elsewhere: string | undefined): string[] {
  if (moved.kind === "done") return [];
  const { unread, unseen } = moved;
  return [elsewhere === undefined ? "Moved to the hub. Restart the other open sessions." : `The crews in ${elsewhere} are in the hub now. Restart the sessions that are open there.`,
    ...unseen.map(keepsPlace), ...notUnderstood(unread)];
}

const keepsPlace = (worker: Worker) =>
  `Nobody can tell whether the worker on ${nameOf(worker)} still runs, so it keeps its place. ${worker.session ? `Close session ${worker.session} if it is finished` : "The next tick asks again"}.`;
