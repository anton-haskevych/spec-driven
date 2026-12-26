import type { Git } from "../core/git";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { parseDoc } from "../record/document";
import { readBlobBatch } from "../record/ref";
import { readSessionDoc, sameActor, sessionDocPath, SESSIONS_FOLDER, type SessionDoc } from "../sessions/session-doc";
import type { PhaseAction } from "./phase-work";

const LOCAL = { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" };
export const WORK_WALK = "--max-count=50";

interface Edit {
  phaseBlob: string;
  stamp?: { path: string; blob: string };
  kind: string;
  task: string;
  author: string;
  at: string;
}

function editOf(entry: string, path: string): Edit[] {
  const [author, at, subject, ...diff] = entry.split("\0");
  const [prefix, kind, , task] = subject?.split(" ") ?? [];
  if (!author || !at || prefix !== "record:" || !task || (kind !== "tick" && kind !== "note")) return [];
  let phaseBlob: string | undefined;
  const stamps = [];
  for (let i = 0; i < diff.length; i += 2) {
    const name = diff[i + 1], blob = diff[i]?.trim().split(" ")[3];
    if (!name || !blob || /^0+$/.test(blob)) continue;
    if (name === path) phaseBlob = blob;
    if (name.startsWith(SESSIONS_FOLDER)) stamps.push({ path: name, blob });
  }
  return phaseBlob ? [{ phaseBlob, stamp: stamps.length === 1 ? stamps[0] : undefined, kind, task, author, at }] : [];
}

function originalWork(edit: Edit, blobs: Map<string, string>, spec: string): PhaseAction[] {
  const doc = readPhaseDoc(parseDoc(blobs.get(edit.phaseBlob) ?? "")).doc;
  if (!doc) return [];
  const { stamp } = edit;
  const session = stamp && readSessionDoc(parseDoc(blobs.get(stamp.blob) ?? "")).doc;
  const writer = session && session.spec === spec && sessionDocPath(session.ref) === stamp?.path ? session : undefined;
  if (edit.kind === "note") {
    if (!doc.handoff) return writer ? [{ what: "a note", actor: writer, who: writer.who, at: writer.lastWriteAt }] : [];
    const { actor, by, at } = doc.handoff;
    return [attributed({ what: "a note", actor, at }, by, writer, edit)];
  }
  const task = doc.tasks.find(({ id }) => id === edit.task);
  if (!task?.done || !task.doneAt) return [];
  return [attributed({ what: "a tick", actor: task.doneBySession, at: task.doneAt }, task.doneBy, writer, edit)];
}

function attributed(action: PhaseAction, by: string | undefined, writer: SessionDoc | undefined, edit: Edit): PhaseAction {
  if (writer && (action.actor ? sameActor(writer, action.actor) : by === writer.ref.id))
    return { ...action, actor: writer, who: writer.who };
  if (!action.actor && !writer && Date.parse(action.at) === Date.parse(edit.at)) return { ...action, displayAuthor: edit.author };
  return action;
}

export function recordWork(git: Git, tip: string, spec: string, phase: string): PhaseAction[] {
  const path = phaseDocPath(spec, phase);
  const log = git.run(["log", WORK_WALK, "--first-parent", "--no-renames", "--full-diff", "--raw", "--no-abbrev", "-z",
    "--format=%x1e%an%x00%aI%x00%s", tip, "--", ":(top,literal)" + path], { env: LOCAL });
  if (log.code !== 0) return [];
  const edits = log.stdout.split("\x1e").slice(1).flatMap((entry) => editOf(entry, path));
  if (!edits.length) return [];
  const versions = new Set(edits.flatMap(({ phaseBlob, stamp }) => stamp ? [phaseBlob, stamp.blob] : [phaseBlob]));
  const blobs = readBlobBatch(git, [...versions], LOCAL);
  return blobs.ok ? edits.flatMap((edit) => originalWork(edit, blobs.value, spec)) : [];
}
