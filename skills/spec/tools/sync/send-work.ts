import { claimsIn } from "../claims/claim-store";
import type { Result } from "../core/result";
import type { NewEvent } from "../hub/event-kinds";
import { read, type Hub } from "../hub/open";
import { phaseDocDone, readJoinedPlan } from "../plan/state-source";
import { seenPulls } from "../pr/seen-pulls";
import { pullOf, SAFE, whyCommitsStay } from "../publish/branch-rules";
import type { CommitPush } from "../publish/push-commit";
import { confirmedIn } from "../record/confirmed";
import type { RecordView } from "../record/view";
import { forgetFolder, noteTold, phaseFolders, phaseFoldersIn, settleFolder, type PhaseFolder } from "../sessions/phase-folders";
import { savedRef, type Copy } from "../sessions/saved-copy";
import { whatToTell, type Looked } from "../sessions/saved-edits-rules";
import type { CopyOutcome, Copying, FolderLook, Pushed } from "./saved-edits";
import type { Sent } from "./send";
import { storedMain } from "./tips";

// Brings what is only in a folder to the remote: its commits to their branch when that may move, and the rest to a copy.

export interface FolderPorts {
  look(): Result<FolderLook>;
  push(sha: string, branch: string, board: RecordView): CommitPush;
  save(copying: Copying): CopyOutcome;
}

export interface WorkPorts {
  hub: Hub;
  project: string;
  now(): number;
  // Undefined: it is gone.
  folder(path: string): FolderPorts | undefined;
  // Deletes a copy. Any clone can.
  forget(ref: string, sha: string): Pushed;
  // Reads the remote now. Answers with why it couldn't.
  refresh(): Promise<string | undefined>;
}

export async function sendWork(ports: WorkPorts, goesOn: () => boolean): Promise<Sent> {
  const { hub, project } = ports, asked = read(hub, (db) => phaseFoldersIn(db, project, true));
  if (!asked.ok) return { kind: "problem", reason: asked.reason };
  let count = 0;
  for (const row of asked.value) {
    if (!goesOn()) break;
    const sent = await sendFolder(ports, row);
    // The next folder has the same remote.
    if (sent.kind === "problem") return sent;
    if (sent.kind === "sent") count += sent.count;
  }
  if (asked.value.length) forgetFinished(ports);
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
  const { count, stays } = moved, inTheWay = stays !== undefined && { stays };
  const outcome = folder.save({ spec: row.spec, phase: row.phase, by: { ...placeOf(row), session: row.session, at: new Date(row.askedAt ?? 0).toISOString(), ...(look.value.branch && { branch: look.value.branch }) }, ...(row.copy && { last: row.copy }) });
  switch (outcome.kind) {
    case "offline": return tooLate(ports, row, outcome.reason);
    case "declined":
    case "failed": return settled(ports, row, { problem: { reason: outcome.reason }, ...inTheWay }, row.copy, count);
    case "nothing": {
      const gone = row.copy && ports.forget(savedRef(row, placeOf(row)), row.copy.sha);
      return gone?.kind === "offline" ? tooLate(ports, row, gone.reason) : settled(ports, row, { ...inTheWay }, undefined, count + (row.copy ? 1 : 0));
    }
    default: {
      const { copy } = outcome;
      return settled(ports, row, { copy: { edited: look.value.edited.length > 0, leftOut: copy.leftOut }, ...inTheWay }, copy, count + (outcome.kind === "saved" ? 1 : 0));
    }
  }
}

const placeOf = ({ person, host, folder }: PhaseFolder) => ({ person, host, cwd: folder });

async function moveBranch(ports: WorkPorts, row: PhaseFolder, folder: FolderPorts, { head, branch, secret }: FolderLook): Promise<{ count: number; stays?: string } | { offline: string }> {
  const { hub, project } = ports, problem = await ports.refresh();
  if (problem !== undefined) return { offline: problem };
  const pulls = seenPulls(hub, project), main = storedMain(hub, project);
  const now = read(hub, (db) => ({ board: confirmedIn(db, project), holder: claimsIn(db, project).find(({ spec, phase }) => spec === row.spec && phase === row.phase)?.session }));
  if (!pulls.ok || !main.ok || !now.ok) return { count: 0 };
  const { board, holder } = now.value, pull = pullOf(pulls.value, branch);
  const why = whyCommitsStay({ isYours: holder === row.session || (row.isReleased && holder === undefined), ...(branch && { branch }), ...(main.value && { main: main.value.name }), ...(pull && { pull }), ...(secret && { secret }) });
  if (why || !branch) return { count: 0, ...(why?.reason !== undefined && { stays: why.reason }) };
  const pushed = folder.push(head, branch, board);
  if (pushed.kind === "pushed") return { count: 1 };
  if (pushed.kind === "offline") return { offline: pushed.reason };
  if (pushed.kind === "gone" && pushed.isBehind) return { count: 0, stays: `${branch} has commits on origin that this folder lacks, so yours can't go there. Merge origin/${branch} here. ${SAFE}` };
  return { count: 0, stays: `Your commits don't go to ${branch} now: ${pushed.reason.replace(/^\w{7}: /, "")}. ${SAFE}` };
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

const QUIET_MS = 24 * 60 * 60_000;

// A phase that is done and that nobody has needs no copies any more. Only this computer deletes its own.
function forgetFinished(ports: WorkPorts): void {
  const rows = phaseFolders(ports.hub, ports.project);
  for (const row of rows.ok ? rows.value : []) {
    if (!row.copy || !(row.isReleased || (row.askedAt ?? 0) < ports.now() - QUIET_MS) || !isFinished(ports, row)) continue;
    if (ports.forget(savedRef(row, placeOf(row)), row.copy.sha).kind !== "offline") forgetFolder(ports.hub, row);
  }
}

function isFinished({ hub, project }: WorkPorts, { spec, phase }: PhaseFolder): boolean {
  const found = read(hub, (db) => !claimsIn(db, project).some((claim) => claim.spec === spec && claim.phase === phase)
    && readJoinedPlan(confirmedIn(db, project), spec)?.phases.some((doc) => doc.id === phase && phaseDocDone(doc)));
  return found.ok && found.value === true;
}
