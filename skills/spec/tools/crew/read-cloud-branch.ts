import { bringCommit } from "../core/bring-commit";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { CloudCommit } from "./rules/cloud-report";

const NOTES = "%(trailers:key=Spec-Session,key=Spec-Task,key=Spec-Evidence,key=Spec-State,key=Spec-Ack,unfold,separator=%x1f)";

// The commits of a cloud worker's own line, oldest first. What a merge brought in is somebody else's work and stays out.
// A failure says nothing about the worker: its branch was not read.
export function readCloudBranch(git: Git, { base, tip }: { base: string; tip: string }): Result<CloudCommit[]> {
  const lacking = [base, tip].find((sha) => !bringCommit(git, sha));
  if (lacking) return { ok: false, reason: `${lacking.slice(0, 7)} is not in this clone and the remote gave none` };
  return localCloudHistory(git, base, tip);
}

export function localCloudHistory(git: Git, base: string, tip: string): Result<CloudCommit[]> {
  const log = git.out(["log", "--reverse", "--first-parent", `--format=%x1e%H%x1f%s%x1f%b%x1f${NOTES}`, `${base}..${tip}`, "--"]);
  if (!log.ok) return log;
  return { ok: true, value: log.value.split("\x1e").slice(1).map((entry) => {
    const [sha = "", subject = "", body = "", ...notes] = entry.split("\x1f");
    return { sha, subject, body: body.trim(), notes: notes.map((line) => line.trim()).filter(Boolean).map(noteOf) };
  }) };
}

function noteOf(line: string): CloudCommit["notes"][number] {
  const colon = line.indexOf(":");
  return { name: line.slice(0, colon), value: line.slice(colon + 1).trim() };
}
