import { join } from "node:path";
import { parsePorcelainZ } from "../../core/git-status";
import { noteBody, noteFileText } from "../../core/handoff-note";
import { openPark } from "../../core/park";
import { uncommittedPaths } from "../../workspaces/changes";
import { fileHandoffNote, withManagedEdit } from "../managed-edit";
import { fileProgress } from "./file-progress";
import type { PhaseHandoff } from "./handoff-binding";
import { readEntry } from "./managed-entry-intent";
import { fileEvidence } from "./phase-publication";

const stale = { ok: false, reason: "Keep the original checkout and verify the phase note." } as const;

function commitNote(s: PhaseHandoff, note: string, current: () => boolean) {
  const { git, path, cwd, head } = s;
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all"]);
  const paths = parsePorcelainZ(status.stdout);
  const tip = git.out(["rev-parse", "HEAD"]);
  if (status.code || status.stderr || paths.length !== 1 || paths[0] !== path || !tip.ok || tip.value !== head
    || readEntry(join(cwd, path)) !== note || !current()) return stale;
  if (!git.out(["--literal-pathspecs", "add", "--", path]).ok || !current()) return stale;
  const staged = git.run(["--no-replace-objects", "show", ":" + path]);
  if (staged.code || staged.stdout !== note || readEntry(join(cwd, path)) !== note || !current()) return stale;
  const message = "[handoff] " + s.target.spec + " phase " + s.target.phase;
  return git.out(["--literal-pathspecs", "commit", "--only", "-m", message, "--", path]).ok
    ? { ok: true, value: true } as const : stale;
}

export async function commitFileNote(s: PhaseHandoff, note: string) {
  const { git, cwd, target, file, entry, deps, op } = s;
  const existing = fileEvidence(s);
  if (existing) return noteBody(existing.note) === note ? s : undefined;
  const clean = uncommittedPaths(git);
  const progress = fileProgress(git, cwd, target, file, entry.receipt);
  if (!progress || !clean.ok || clean.value.length || !await s.current()) return;
  const current = () => s.unchanged() && readEntry(s.marker) === undefined && progress.valid();
  const result = await withManagedEdit(cwd, op, progress.authorize(entry.proof), deps, current, context => {
    const text = noteFileText(note, context.previous, target.phase);
    if (!text || text === context.previous || openPark(text) || !current()) return stale;
    const written = fileHandoffNote(note)(context);
    return written.ok ? commitNote(s, text, current) : written;
  }, phase => progress.complete && phase.pointer === progress.pointer && progress.valid());
  if (!result.ok || !await s.current()) return;
  const tip = git.out(["rev-parse", "HEAD"]);
  if (!tip.ok) return;
  const child = { ...s, head: tip.value };
  const committed = fileEvidence(child);
  if (committed && noteBody(committed.note) === note && (committed.commits.at(-2)?.sha ?? target.head) === s.head) return child;
}
