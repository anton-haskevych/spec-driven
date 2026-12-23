import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { bookkeeping } from "../../hub/change";
import { read } from "../../hub/open";
import type { CloneFolder } from "../project-crews";
import { moveClone, wasMoved, type Moved, type MovePorts } from "./move-clone";
import { keep, KEPT } from "./old-folder";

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

// Which of a person's Claude folders the older version worked with. Read from where the file is put away, so a move that
// died can still tell.
function homeOfOlderCrews(machineFolder: string): string | undefined {
  const path = join(machineFolder, KEPT, MEMBERS);
  const members = parseJson(existsSync(path) ? readFileSync(path, "utf8") : "");
  return isRecord(members) && typeof members.claudeHome === "string" ? members.claudeHome : undefined;
}

// Whether there is nothing left to do, so a command doesn't have to ask Git about it.
export function isAllMoved({ hub, machineFolder }: Pick<MachinePorts, "hub" | "machineFolder">, own: string, which: "own clone" | "every clone"): boolean {
  if (existsSync(join(machineFolder, "crew", MEMBERS))) return false;
  const moved = wasMoved(hub, own);
  if (!moved.ok || !moved.value) return false;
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
}

export async function moveCrews(ports: MachinePorts, own: string, which: "own clone" | "every clone"): Promise<Result<MoveReport>> {
  const stopped = stopOlderStarts(ports, own);
  if (!stopped.ok) return stopped;
  const clones = read(ports.hub, (db) => db.query<{ commonDir: string; project: string; mainDir: string }, []>(
    "SELECT common_dir AS commonDir, project, main_dir AS mainDir FROM clones ORDER BY common_dir").all());
  if (!clones.ok) return clones;
  const claudeHome = homeOfOlderCrews(ports.machineFolder);
  const lines: string[] = [], heldUp: string[] = [];
  // Nobody can work in a folder that is gone, so it holds nothing up.
  for (const clone of clones.value.filter(({ commonDir }) => (which === "every clone" || commonDir === own) && existsSync(commonDir))) {
    const moved = await moveClone(clone, { ...ports, claudeHome });
    if (!moved.ok) heldUp.push(`The crews in ${clone.mainDir} can't be moved to the hub yet: ${moved.reason}.`);
    else if (moved.value.kind === "waits") heldUp.push(waiting(moved.value.running, clone.commonDir === own ? "here" : "in " + clone.mainDir));
    else lines.push(...told(moved.value));
  }
  return { ok: true, value: { lines, ...(heldUp.length && { heldUp: heldUp.join("\n") }) } };
}

const waiting = (running: readonly string[], where: string) =>
  `${running.length} worker${running.length === 1 ? "" : "s"} of the older version still run${running.length === 1 ? "s" : ""} ${where}: ${running.join(", ")}. New workers start when they are finished.`;

function told(moved: Exclude<Moved, { kind: "waits" }>): string[] {
  if (moved.kind === "done") return [];
  const unread = moved.unread.length ? [`Not understood, and kept in spec-board/moved-to-hub: ${moved.unread.join(", ")}.`] : [];
  return ["Moved to the hub. Restart the other open sessions.", ...unread];
}
