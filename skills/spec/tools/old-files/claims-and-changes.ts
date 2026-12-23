import type { Database } from "bun:sqlite";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimFromRecord, type Claim } from "../claims/claim";
import { claimKey, claimsIn, putIfFree } from "../claims/claim-store";
import { readHolder } from "../claims/remote";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { MOVED } from "../crew/move/news";
import { keep, KEPT, namesIn } from "../crew/move/old-folder";
import { readCrews } from "../crew/crew-store";
import { isSession, occupies, type Worker } from "../crew/rules/crews";
import { knownWorker } from "../crew/worker-ports";
import { bookkeeping, change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { confirmedIn } from "../record/confirmed";
import type { ChangePlanners } from "../record/next-group";
import { bringIn } from "../record/unsent";
import { oldChange, type OldChange } from "./old-changes";
import { withoutOlderWriters } from "./older-writers";

// The second move out of files: what versions up to 2.101 kept of claims, board changes that were not sent and unfinished
// publishing. It goes over every clone at once, because the hub refuses those versions everywhere from its first step on. A
// row in `moves` says that a clone's files are in, and files that are still there that nobody put them away.

export interface RestPorts {
  hub: Hub;
  runner: Runner;
  planners: ChangePlanners;
  // The session that asks. It runs this version already.
  self?: string;
}

const MOVE = "claims-and-unsent";
const FILES: Record<"claims" | "outbox" | "publishing", RegExp> = {
  claims: /^claims\/.+\.json$/, outbox: /^outbox\/(\d+\.json|flush\.lock)$/, publishing: /^publication-[a-f0-9]+\.json$/,
};

interface Clone { commonDir: string; project: string; mainDir: string; hasRemote: 0 | 1 }

function oldPaths(commonDir: string): string[] {
  const names = ["", "claims", "outbox"].flatMap((folder) => namesIn(stateDirIn(commonDir, folder)).map((name) => join(folder, name)));
  return names.filter((name) => Object.values(FILES).some((pattern) => pattern.test(name))).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

// A clone whose crews still wait for workers of an even older version goes on in its files. Its workers can't read the
// number that stops them.
const LEFT = `SELECT common_dir AS commonDir, project, main_dir AS mainDir, remote IS NOT NULL AS hasRemote FROM clones JOIN projects ON projects.id = project
  WHERE common_dir IN (SELECT common_dir FROM moves WHERE move = 'crew') AND common_dir NOT IN (SELECT common_dir FROM moves WHERE move = '${MOVE}') ORDER BY common_dir`;

const clonesLeft = (hub: Hub): Result<Clone[]> => read(hub, (db) => db.query<Clone, []>(LEFT).all().filter(({ commonDir }) => existsSync(commonDir)));

const wasMoved = (hub: Hub, commonDir: string): boolean => {
  const row = read(hub, (db) => db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = ?").get(commonDir, MOVE) !== null);
  return row.ok && row.value;
};

// For whoever only looks: one line when something of this clone is still in files, so that nobody takes it for lost.
export function leftInFiles(open: () => Result<Hub>, commonDir: string): string | undefined {
  if (!oldPaths(commonDir).some((path) => !FILES.publishing.test(path))) return undefined;
  const opened = open();
  if (!opened.ok) return undefined;
  try {
    return wasMoved(opened.value, commonDir) ? undefined : "An older version left claims or unsent board changes in files here. The next command that changes something brings them in.";
  } finally { opened.value.close(); }
}

// Answers with what a person should read now. What a clone has to say for itself is saved with its rows (`hearNews`).
export async function moveClaimsAndChanges(ports: RestPorts, own: string): Promise<string[]> {
  const { hub } = ports;
  // The process that moved them can have died before it was done with this.
  if (wasMoved(hub, own)) putAway(own);
  const left = clonesLeft(hub);
  if (!left.ok) return [left.reason];
  if (!left.value.length) return [];
  const stopped = bookkeeping.stopOlderPlugins(hub);
  if (!stopped.ok) return [stopped.reason];
  const lines: string[] = [];
  for (const clone of left.value) {
    const { commonDir, mainDir } = clone;
    // What is broken in one clone stops no other.
    const moved = await withoutOlderWriters(commonDir, () => moveClone(ports, clone, stopped.value)).catch((error: unknown) => ({ ok: false, reason: String(error) } as const));
    if (!moved.ok) lines.push(`Claims and unsent changes in ${mainDir} can't be moved to the hub yet: ${moved.reason}. The next command tries again.`);
  }
  return lines;
}

function moveClone(ports: RestPorts, clone: Clone, isFirst: boolean): Result<void> {
  const { hub, planners, runner, self } = ports, { commonDir, project, hasRemote } = clone;
  // The queue's lock is a folder.
  const files = oldPaths(commonDir).filter((path) => path.endsWith(".json")).map((path) => ({ path, text: readFileSync(stateDirIn(commonDir, path), "utf8") }));
  const of = (kind: keyof typeof FILES) => files.filter(({ path }) => FILES[kind].test(path));
  const claims = of("claims").flatMap(({ text }) => claimFromRecord(parseJson(text)) ?? []);
  const holder = hasRemote ? undefined : readHolder(gitAt(commonDir, runner), hostname());
  const saved = change(hub, (db) => {
    const board = confirmedIn(db, project);
    const changes = of("outbox").map(({ path, text }) => oldChange(path, text, commonDir, { planners, board }));
    bringIn(db, clone, changes.flatMap((each) => "change" in each ? [each.change] : []));
    if (holder) for (const claim of claims) putIfFree(db, project, { claim, holder });
    const workers = isFirst ? workersThere(db, commonDir).filter((worker) => self === undefined || !isSession(worker, self)) : [];
    const news = files.length || workers.length ? [MOVED, ...changeNews(changes), ...claimNews(holder ? [] : unknownThere(db, project, claims)),
      ...publishingNews(of("publishing")), ...workerNews(workers)].join("\n") : null;
    db.run("INSERT INTO moves (common_dir, move, at, news) VALUES (?, ?, ?, ?)", [commonDir, MOVE, Date.now(), news]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  });
  if (saved.ok) putAway(commonDir);
  return saved;
}

function putAway(commonDir: string): void {
  for (const path of oldPaths(commonDir)) keep(stateDirIn(commonDir), path);
}

// The remote decides about claims, and what it has is in the hub since the last round. Before the first one nobody can tell.
function unknownThere(db: Database, project: string, claims: readonly Claim[]): Claim[] {
  const isRead = db.query("SELECT 1 FROM synced WHERE project = ? AND claims_at IS NOT NULL").get(project) !== null;
  const known = new Set(claimsIn(db, project).map(claimKey));
  return isRead ? claims.filter((claim) => !known.has(claimKey(claim))) : [];
}

function changeNews(changes: readonly OldChange[]): string[] {
  const brought = changes.filter((each) => "change" in each).length, left = changes.flatMap((each) => "why" in each ? [`${each.about} (${each.why})`] : []);
  return [...brought ? [`${brought} board ${brought === 1 ? "change" : "changes"} of the older version ${brought === 1 ? "is" : "are"} sent now.`] : [],
    ...left.length ? [`Not sent, and kept in spec-board/${KEPT}/outbox: ${left.join(", ")}.`] : []];
}

const claimNews = (claims: readonly Claim[]): string[] => claims.map(({ spec, phase, sessionId }) =>
  `Phase ${phase} of ${spec} was claimed on this computer only (session ${sessionId}), so everybody sees it as free. Whoever works on it takes it again: claim take ${spec} ${phase}.`);

// An older publication can't be continued. A new one compares with main first, so nothing is published twice.
function publishingNews(files: readonly { text: string }[]): string[] {
  return files.flatMap(({ text }) => {
    const saved = parseJson(text), entry = isRecord(saved) && isRecord(saved.entry) ? saved.entry : undefined;
    const progress = isRecord(entry?.progress) ? entry.progress : undefined;
    return progress ? [`Publishing the documents of commit ${String(progress.source).slice(0, 7)} was not finished. Run publish-docs again in its folder.`] : [];
  });
}

function workersThere(db: Database, commonDir: string): Worker[] {
  const { runs, workers } = readCrews(db, Date.now());
  const here = new Set(runs.filter((run) => run.commonDir === commonDir).map(({ id }) => id));
  return workers.filter((worker) => occupies(worker) && worker.run !== undefined && here.has(worker.run) && worker.session !== undefined);
}

const workerNews = (workers: readonly Worker[]): string[] => workers.length
  ? [`These workers run the older version and can't save anything any more: ${workers.map((worker) => `${worker.title} (${knownWorker(worker).id})`).join(", ")}. Ask the user to close them. Their crew starts the phases again.`] : [];
