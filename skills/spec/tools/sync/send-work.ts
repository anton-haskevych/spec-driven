import { claimsIn } from "../claims/claim-store";
import type { Result } from "../core/result";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import { phaseDocDone, readJoinedPlan } from "../plan/state-source";
import type { CommitPush } from "../publish/push-commit";
import { confirmedIn } from "../record/confirmed";
import type { RecordView } from "../record/view";
import { forgetAside, forgetFolder, noteTold, phaseFolders, phaseFoldersIn, recheckCopies, setAside, settleFolder, stillWorkingIn, type PhaseFolder } from "../sessions/phase-folders";
import type { Copy, OwnCopy } from "../sessions/saved-copy";
import { lostWords, mustStay, SAFE, whatToTell, type InTheWay, type Looked } from "../sessions/saved-edits-rules";
import type { AfterMerge } from "../pr/after-merge";
import type { Whereabouts } from "./left-copies";
import type { CopyOutcome, Copying, FolderLook, Pushed } from "./saved-edits";
import type { Sent } from "./send";
import { whyCommitsWait } from "./why-commits-wait";

// Brings what is only in a folder to the remote: its commits to their branch when that may move, and the rest to a copy.

export interface FolderPorts {
  // Which folder this is. Another one can be made at the same path.
  made: string | undefined;
  look(): Result<FolderLook>;
  // Where the files of an earlier copy are now (sync/left-copies.ts).
  whereabouts(sha: string, edited?: readonly string[]): Result<Whereabouts>;
  // Only a proven "yes".
  contains(tip: string, commit: string): boolean;
  push(sha: string, branch: string, board: RecordView): CommitPush;
  save(copying: Copying): CopyOutcome;
}

export interface WorkPorts {
  hub: Hub;
  project: string;
  now(): number;
  // Undefined: it is gone.
  folder(path: string): FolderPorts | undefined;
  // Where the work of a phase goes on once the PR of its branch is merged, by this board.
  afterMerge(row: PhaseFolder, branch: string, board: RecordView): AfterMerge;
  // Deletes a copy. Any clone can.
  forget(copy: OwnCopy): Pushed;
  // Reads the remote now. Answers with why it couldn't.
  refresh(): Promise<string | undefined>;
}

export async function sendWork(ports: WorkPorts, goesOn: () => boolean): Promise<Sent> {
  const { hub, project } = ports, asked = read(hub, (db) => phaseFoldersIn(db, project, true));
  if (!asked.ok) return { kind: "problem", reason: asked.reason };
  let count = 0;
  for (const row of asked.value) {
    if (!goesOn()) break;
    const current = read(hub, (db) => stillWorkingIn(db, row));
    if (!current.ok) return { kind: "problem", reason: current.reason };
    if (!current.value) continue;
    const sent = await sendFolder(ports, row);
    // The next folder has the same remote.
    if (sent.kind === "problem") return sent;
    if (sent.kind === "sent") count += sent.count;
  }
  if (asked.value.length) await forgetFinished(ports);
  return count ? { kind: "sent", count } : { kind: "nothing" };
}

async function sendFolder(ports: WorkPorts, row: PhaseFolder): Promise<Sent> {
  const { hub } = ports, folder = ports.folder(row.folder);
  // Whatever was saved of it is all there is.
  if (!folder) return done(settleFolder(hub, row, { copy: row.copy, told: row.told }), 0);
  const look = folder.look();
  if (!look.ok) return settled(ports, row, { problem: { reason: look.reason } }, row.copy, 0);
  const moved = look.value.ahead ? await moveBranch(ports, row, folder, look.value) : { count: 0 };
  if ("offline" in moved) return tooLate(ports, row, moved.offline);
  if ("reassigned" in moved) return { kind: "nothing" };
  // Asking the remote took a while, and meanwhile the folder can be another one.
  const now = look.value.ahead ? ports.folder(row.folder) : folder, seen = now === folder ? look : now?.look();
  if (!now || !seen) return done(settleFolder(hub, row, { copy: row.copy, told: row.told }), moved.count);
  if (moved.count && seen.ok && !seen.value.ahead) {
    const asked = recheckCopies(hub, row);
    if (!asked.ok) return { kind: "problem", reason: asked.reason };
  }
  return seen.ok ? copyFolder(ports, row, now, seen.value, moved) : settled(ports, row, { problem: { reason: seen.reason } }, row.copy, moved.count);
}

interface Moved { count: number; stays?: InTheWay }

// `isAgain`: something else was at the ref, and that is what `row.copy` says now.
function copyFolder(ports: WorkPorts, row: PhaseFolder, folder: FolderPorts, look: FolderLook, moved: Moved, isAgain = false): Sent {
  const lost = row.copy && lostOf(folder, row.copy, look);
  if (row.copy && lost) {
    // Whoever restored it here already knows.
    const isNews = lost.length > 0 && !row.restored.includes(row.copy.sha);
    const kept = setAside(ports.hub, row, row.copy, newsOf(ports, row, isNews ? [lostWords(lost, `${row.spec} ${row.phase}`)] : []));
    if (!kept.ok) return { kind: "problem", reason: kept.reason };
    row = { ...withCopy(row, undefined), aside: [...row.aside, row.copy] };
  }
  const { copy: last } = row, { count, stays } = moved, inTheWay = stays !== undefined && { stays }, outcome = folder.save(copyingOf(row, folder.made, look));
  if (outcome.kind === "saved" || outcome.kind === "same")
    return settled(ports, row, { copy: { edited: look.edited.length > 0, leftOut: [...outcome.copy.leftOut, ...(look.journals ?? []).map((path) => ({ path, why: "is a journal" }))] }, ...inTheWay }, outcome.copy, count + (outcome.kind === "saved" ? 1 : 0));
  const isDone = outcome.kind === "nothing", answer = outcome.kind !== "nothing" ? outcome : last ? ports.forget(last) : { kind: "pushed" as const };
  switch (answer.kind) {
    case "pushed": return settled(ports, row, { ...inTheWay }, undefined, count + (last ? 1 : 0));
    case "offline": return tooLate(ports, row, answer.reason);
    // One that can't be deleted does no harm, and the next turn asks again.
    case "failed": case "declined": return settled(ports, row, { ...(!isDone && { problem: { reason: answer.reason } }), ...inTheWay }, last, count);
    case "elsewhere": {
      if (isAgain) return settled(ports, row, { problem: { reason: "something else changes its copy on origin" }, ...inTheWay }, last, count);
      const found = answer.sha === undefined ? undefined : { ref: answer.ref, sha: answer.sha, ...(folder.made && { made: folder.made }), tree: "", parents: "", leftOut: [] };
      return copyFolder(ports, withCopy(row, found), folder, look, moved, true);
    }
  }
}

const withCopy = ({ copy: _, ...row }: PhaseFolder, copy: Copy | undefined): PhaseFolder => ({ ...row, ...(copy && { copy }) });

function copyingOf({ spec, phase, person, host, folder, session, askedAt, copy, aside }: PhaseFolder, made: string | undefined, { branch }: FolderLook): Copying {
  const after = aside.at(-1)?.sha;
  return { spec, phase, by: { person, host, cwd: folder, ...(made && { made }), session, at: new Date(askedAt ?? 0).toISOString(), ...(branch && { branch }) }, ...(copy && { last: copy }), ...(after && { after }) };
}

// The files a copy has to stay for. When nobody can tell where they are, it stays without a word about them.
function lostOf(folder: FolderPorts, copy: Copy, { edited, during }: FolderLook): readonly string[] | undefined {
  const isSameFolder = copy.made === folder.made;
  // In the middle of a rebase or a merge the folder shows neither, and the next copy leads to both.
  if (isSameFolder && during) return undefined;
  const found = folder.whereabouts(copy.sha, isSameFolder ? edited : undefined);
  if (!found.ok) return [];
  return mustStay(found.value, { isSameFolder, isClean: !edited.length }) ? found.value.lost : undefined;
}

async function moveBranch(ports: WorkPorts, row: PhaseFolder, folder: FolderPorts, { head, branch, held }: FolderLook): Promise<Moved | { offline: string } | { reassigned: true }> {
  const { hub, project } = ports, problem = await ports.refresh();
  if (problem !== undefined) return { offline: problem };
  const board = read(hub, (db) => stillWorkingIn(db, row) ? confirmedIn(db, project) : undefined);
  if (!board.ok) return { offline: board.reason };
  if (!board.value) return { reassigned: true };
  const confirmed = board.value, why = whyCommitsWait(hub, project, row, { ...(branch && { branch }), ...(held && { held }) }, (merge) => folder.contains(head, merge), branch ? () => ports.afterMerge(row, branch, confirmed) : undefined);
  if (why || !branch) return { count: 0, ...(why && why !== "quiet" && { stays: why }) };
  const pushed = folder.push(head, branch, confirmed);
  if (pushed.kind === "pushed") return { count: 1 };
  if (pushed.kind === "offline") return { offline: pushed.reason };
  if (pushed.kind === "gone" && pushed.isBehind) return { count: 0, stays: { reason: `${branch} has commits on origin that this folder lacks, so yours can't go there. Merge origin/${branch} here.`, ifCopied: SAFE } };
  return { count: 0, stays: { reason: `Your commits don't go to ${branch} now: ${pushed.reason.replace(/^\w{7}: /, "")}.`, ifCopied: SAFE } };
}

function settled(ports: WorkPorts, row: PhaseFolder, looked: Looked, copy: Copy | undefined, count: number): Sent {
  const { told, lines } = whatToTell(row.told, looked, ports.now());
  return done(settleFolder(ports.hub, row, { copy, told, news: newsOf(ports, row, lines) }), count);
}

// It stays asked for, and is told once when it takes long.
function tooLate(ports: WorkPorts, row: PhaseFolder, reason: string): Sent {
  const { told, lines } = whatToTell(row.told, { problem: { reason, since: row.lateSince ?? ports.now() } }, ports.now());
  if (lines.length) noteTold(ports.hub, row, { told, news: newsOf(ports, row, lines) });
  return { kind: "problem", reason };
}

const done = (saved: Result<void>, count: number): Sent => !saved.ok ? { kind: "problem", reason: saved.reason } : count ? { kind: "sent", count } : { kind: "nothing" };

const newsOf = ({ project }: WorkPorts, { spec, phase, session, person }: PhaseFolder, lines: readonly string[]): NewEvent[] =>
  lines.map((text) => ({ project, kind: "saved-edits", spec, phase, person, toSession: session, text }));

const DAY_MS = 24 * 60 * 60_000;
// Nobody is offered the copies of a finished phase. So once their edits are nowhere else, only time can tell that nobody
// misses them.
const MISSED_MS = 30 * DAY_MS;

// A phase that is done and that nobody has needs no copies any more. Only this computer deletes its own.
async function forgetFinished(ports: WorkPorts): Promise<void> {
  const rows = phaseFolders(ports.hub, ports.project), due = (rows.ok ? rows.value : []).flatMap((row) => {
    const quiet = Math.max(0, ports.now() - (row.askedAt ?? 0)), hasFolder = row.copy && ports.folder(row.folder)?.made === row.copy.made;
    const copy = row.copy && quiet >= (!hasFolder ? MISSED_MS : row.isReleased ? 0 : DAY_MS) ? row.copy : undefined, aside = quiet >= MISSED_MS ? row.aside : [];
    return (copy || aside.length) && isFinished(ports, row) ? [{ row, copy, aside }] : [];
  });
  // Somebody can have opened the phase again since this computer looked.
  if (!due.length || await ports.refresh() !== undefined) return;
  for (const { row, copy, aside } of due.filter(({ row }) => isFinished(ports, row))) {
    if (copy && isGone(ports, copy)) forgetFolder(ports.hub, row);
    for (const each of aside) if (isGone(ports, each)) forgetAside(ports.hub, row, each.sha);
  }
}

// When an answer got lost, a newer one of the same folder is there.
function isGone({ forget }: WorkPorts, copy: OwnCopy): boolean {
  const first = forget(copy), last = first.kind === "elsewhere" && first.sha !== undefined ? forget({ ref: first.ref, sha: first.sha }) : first;
  return last.kind === "pushed" || last.kind === "elsewhere";
}

function isFinished({ hub, project }: WorkPorts, { spec, phase }: PhaseFolder): boolean {
  const found = read(hub, (db) => !claimsIn(db, project).some((claim) => claim.spec === spec && claim.phase === phase)
    && readJoinedPlan(confirmedIn(db, project), spec)?.phases.some((doc) => doc.id === phase && phaseDocDone(doc)));
  return found.ok && found.value === true;
}
