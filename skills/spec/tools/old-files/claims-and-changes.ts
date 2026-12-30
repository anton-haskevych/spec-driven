import { readHolder } from "../claims/read-holder";
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimFromRecord, type Claim } from "../claims/claim";
import { claimKey, claimsIn, putIfFree } from "../claims/claim-store";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { MOVED } from "../crew/move/news";
import { errorCode } from "../claims/atomic-file";
import { keep, namesIn } from "../crew/move/old-folder";
import { readCrews } from "../crew/crew-store";
import { isSession, occupies, type Worker } from "../crew/rules/crews";
import { bookkeeping, change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { plannersOfOldVersions } from "../plan/intents";
import { bringIn, unsentIn } from "../record/unsent";
import { crewId } from "../runtime/identity";
import type { AskRemote } from "./ask-remote";
import { landedAmong, type BoardHistory, type Planning } from "./landed";
import { changeNews, claimNews, notAsked, publishingNews, workerNews } from "./moved-news";
import { oldChanges } from "./old-changes";
import { withoutOlderWriters } from "./older-writers";

// The second move out of files: what versions up to 2.101 kept of claims, board changes that were not sent and unfinished
// publishing. A clone is moved by the first command that changes something there. A row in `moves` says that its files are
// in, and files that are still there that nobody put them away.

export interface RestPorts {
  hub: Hub;
  runner: Runner;
  // What the remote has now. Asked only when there is something to compare with it.
  ask: AskRemote;
  planning: Planning;
  // The session that asks. It runs this version already.
  self?: string;
}

const MOVE = "claims-and-unsent";
const FILES: Record<"claims" | "outbox" | "publishing", RegExp> = {
  claims: /^claims\/.+\.json$/, outbox: /^outbox\/(\d+\.json|flush\.lock)$/, publishing: /^publication-[a-f0-9]+\.json$/,
};

interface Clone { commonDir: string; project: string }

function oldPaths(commonDir: string): string[] {
  const names = ["", "claims", "outbox"].flatMap((folder) => namesIn(stateDirIn(commonDir, folder)).map((name) => join(folder, name)));
  return names.filter((name) => Object.values(FILES).some((pattern) => pattern.test(name))).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

interface OldFile { path: string; text: string }

// The queue's lock is a folder.
function readOld(commonDir: string): Result<OldFile[]> {
  const files: OldFile[] = [];
  for (const path of oldPaths(commonDir).filter((each) => each.endsWith(".json"))) {
    const file = stateDirIn(commonDir, path);
    try { files.push({ path, text: readFileSync(file, "utf8") }); }
    catch (error) {
      // Somebody moved it since it was listed.
      if (errorCode(error) === "ENOENT") continue;
      return { ok: false, reason: `${file} can't be read (${errorCode(error)}). Make it readable, or move it to another folder when nothing in it matters` };
    }
  }
  return { ok: true, value: files };
}

const isMovedIn = (db: Database, commonDir: string, move: string): boolean => db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = ?").get(commonDir, move) !== null;

const wasMoved = (hub: Hub, commonDir: string, move = MOVE): boolean => {
  const row = read(hub, (db) => isMovedIn(db, commonDir, move));
  return row.ok && row.value;
};

const hasOldChanges = (commonDir: string): boolean => oldPaths(commonDir).some((path) => FILES.outbox.test(path) && path.endsWith(".json"));

// For whoever only looks: one line when something of this clone is still in files, so that nobody takes it for lost.
export function leftInFiles(open: () => Result<Hub>, commonDir: string): string | undefined {
  if (!oldPaths(commonDir).some((path) => !FILES.publishing.test(path))) return undefined;
  const opened = open();
  if (!opened.ok) return undefined;
  try {
    if (wasMoved(opened.value, commonDir)) return undefined;
    const files = readOld(commonDir);
    return "An older version left claims or unsent board changes in files here. " + (files.ok ? "The next command that changes something brings them in, once the remote answers." : files.reason + ".");
  } finally { opened.value.close(); }
}

// `why` it couldn't be done yet, and how whoever runs the command is told.
interface NotYet { why: string; said: string }

// Answers with what to say when it couldn't be done yet. What it has to say otherwise is saved with the rows (`hearNews`).
export async function moveClaimsAndChanges(ports: RestPorts, clone: Clone): Promise<string[]> {
  const notYet = await moveOnce(ports, clone);
  return notYet ? [notYet.said] : [];
}

async function moveOnce(ports: RestPorts, clone: Clone): Promise<NotYet | undefined> {
  const { hub } = ports, { commonDir } = clone;
  // The process that moved them can have died before it was done with this.
  if (wasMoved(hub, commonDir)) putAway(commonDir);
  // A clone whose crews still wait for workers of an even older version goes on in its files. Its workers can't read the
  // number that stops them.
  if (wasMoved(hub, commonDir) || !wasMoved(hub, commonDir, "crew")) return undefined;
  const stopped = bookkeeping.stopOlderPlugins(hub, Date.now());
  if (!stopped.ok) return { why: stopped.reason, said: stopped.reason };
  // Commands that start together wait here for the first one, and then find no files.
  const moved = await withoutOlderWriters(commonDir, () => moveClone(ports, clone, stopped.value))
    .catch((error: unknown) => ({ ok: false, reason: String(error) } as const));
  return moved.ok ? moved.value : { why: moved.reason, said: `Claims and unsent changes of the older version can't be moved to the hub yet: ${moved.reason}. The next command tries again.` };
}

// For whoever sends: what was saved in a clone since goes after what an older version left there in files. Answers with the
// clones where something is left, and why. What a move has to say waits for the next command there.
export async function bringOlder(ports: RestPorts, project: string, commonDirs: ReadonlySet<string>): Promise<ReadonlyMap<string, string>> {
  const stuck = new Map<string, string>();
  for (const commonDir of [...commonDirs].filter(hasOldChanges)) {
    const notYet = await moveOnce(ports, { commonDir, project });
    if (hasOldChanges(commonDir)) stuck.set(commonDir, notYet?.why ?? "its crews are moved first");
  }
  return stuck;
}

// `stoppedAt`: when the older versions were stopped.
async function moveClone({ hub, planning, runner, self, ask }: RestPorts, clone: Clone, stoppedAt: number): Promise<Result<NotYet | undefined>> {
  const { commonDir, project } = clone;
  const read = readOld(commonDir);
  if (!read.ok) return read;
  const files = read.value;
  const of = (kind: keyof typeof FILES) => files.filter(({ path }) => FILES[kind].test(path));
  const claims = of("claims").flatMap(({ text }) => claimFromRecord(parseJson(text)) ?? []), git = gitAt(commonDir, runner);
  const hasRemote = git.out(["remote", "get-url", "origin"]).ok, holder = hasRemote ? undefined : readHolder(git, hostname());
  // Whatever an older version still had under way has arrived by now or never will.
  let history: BoardHistory | undefined;
  if (hasRemote && (claims.length || of("outbox").length)) {
    const board = await ask(commonDir);
    if (!board.ok) return { ok: true, value: { why: `the remote didn't answer (${board.reason.trim()})`, said: notAsked({ changes: of("outbox").length, claims: claims.length }, board.reason) } };
    history = board.value;
  }
  const changes = oldChanges(of("outbox").map(({ path, text }) => ({ name: path, text })), commonDir, planning.planners,
    (each) => history ? landedAmong(history, each, { ...planning, planners: plannersOfOldVersions }) : new Set());
  const saved = change(hub, (db) => {
    // By one that this one waited for.
    if (isMovedIn(db, commonDir, MOVE)) return { ok: true, value: undefined, events: "bookkeeping" };
    // What a session here saved in the hub it saved with this version.
    const upToDate = [self, ...unsentIn(db, project).flatMap((each) =>
      each.commonDir === commonDir && each.actor && !each.authorProblem ? [crewId(each.actor.ref)] : [])].filter((session) => session !== undefined);
    bringIn(db, clone, changes.flatMap((each) => "change" in each ? [each.change] : []));
    if (holder) for (const claim of claims) putIfFree(db, project, { claim, holder });
    const workers = workersThere(db, commonDir).filter((worker) => worker.madeAt < stoppedAt && !upToDate.some((session) => isSession(worker, session)));
    const news = files.length || workers.length ? [MOVED, ...changeNews(changes), ...claimNews(holder ? [] : unknownThere(db, project, claims)),
      ...publishingNews(of("publishing")), ...workerNews(workers)].join("\n") : null;
    db.run("INSERT INTO moves (common_dir, move, at, news) VALUES (?, ?, ?, ?)", [commonDir, MOVE, Date.now(), news]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
  if (!saved.ok) return saved;
  putAway(commonDir);
  return { ok: true, value: undefined };
}

function putAway(commonDir: string): void {
  for (const path of oldPaths(commonDir)) keep(stateDirIn(commonDir), path);
}

// The remote decides about claims, and it was just asked.
function unknownThere(db: Database, project: string, claims: readonly Claim[]): Claim[] {
  const known = new Set(claimsIn(db, project).map(claimKey));
  return claims.filter((claim) => !known.has(claimKey(claim)));
}

function workersThere(db: Database, commonDir: string): Worker[] {
  const { runs, workers } = readCrews(db, Date.now());
  const here = new Set(runs.filter((run) => run.commonDir === commonDir).map(({ id }) => id));
  return workers.filter((worker) => occupies(worker) && worker.run !== undefined && here.has(worker.run) && worker.session !== undefined);
}
