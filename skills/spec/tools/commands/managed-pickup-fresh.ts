import { lstatSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import type { Git } from "../core/git";
import { groupInFlightFile, IN_FLIGHT_DIR, LEGACY_IN_FLIGHT, phaseInFlightFile } from "../core/in-flight";
import type { PhaseState } from "../core/spec-state";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { PickupTarget } from "./managed-pickup-plan";

export function freshNotes(dir: string, phase: PhaseState) {
  const group = phase.edges.pr ?? DEFAULT_PR_GROUP;
  return { dir, paths: [phaseInFlightFile(phase.id), groupInFlightFile(group), LEGACY_IN_FLIGHT] };
}

export type FreshNotes = ReturnType<typeof freshNotes>;

export function notesAbsent({ dir, paths }: FreshNotes): boolean {
  if (realpathSync(dir) !== dir) return false;
  const parent = lstatSync(join(dir, IN_FLIGHT_DIR), { throwIfNoEntry: false });
  return (!parent || parent.isDirectory()) && paths.every((path) => !lstatSync(join(dir, path), { throwIfNoEntry: false }));
}

export function noPriorNotes(git: Git, cwd: string, target: PickupTarget, notes: FreshNotes): boolean {
  if (!notesAbsent(notes)) return false;
  const paths = notes.paths.map((path) => relative(cwd, join(notes.dir, path)));
  const shallow = git.run(["rev-parse", "--is-shallow-repository"]);
  if (shallow.code || shallow.stderr || shallow.stdout.trim() !== "false") return false;
  const tree = git.run(["--no-replace-objects", "--literal-pathspecs", "ls-tree", target.head, "--", ...paths]);
  if (tree.code || tree.stderr || tree.stdout) return false;
  const files = paths.map((path) => ":(literal,icase)" + path);
  const prior = git.run(["--no-replace-objects", "log", "--full-history", "-1", "--format=%H", target.head, "--", ...files],
    { timeoutMs: 10_000 });
  return prior.code === 0 && !prior.stderr && !prior.stdout;
}
