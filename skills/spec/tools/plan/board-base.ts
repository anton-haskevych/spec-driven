import type { Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { Result } from "../core/result";
import type { CommittedDocs } from "../core/spec-docs";
import { documentsAt } from "../mainline/main-documents";
import { newestMain } from "../mainline/newest-main";
import { publishedSettings, SETTINGS_FILE, type ProjectSettings } from "../playbook/settings";
import { pinDefault } from "../publish/snapshot";
import { sharedMain } from "../sync/shared";

export interface BoardBase {
  tip: string;
  settings: ProjectSettings;
  docs: CommittedDocs;
}

// The switch is read from the default branch, so a tree cut before it was turned on agrees.
export function boardBase(git: Git, branch: string, neverQueued: string): Result<BoardBase> {
  const tip = pinDefault(git, branch);
  if (!tip.ok) return { ok: false, reason: `Can't reach origin (${tip.reason}); ${neverQueued} is never queued, so run it again when origin answers.` };
  return withBoardOn(branch, tip.value, documentsAt(git, tip.value));
}

// The same by the newest main that this computer knows, for what is saved here first. Its documents are only the settings and
// what a board shows of each spec, and all of those in `whole`.
export function boardBaseHere(git: Git, branch: string, whole: readonly string[] = []): Result<BoardBase> {
  const { sha } = newestMain(git, branch, sharedMain(git), hasCommit);
  if (sha === undefined) return { ok: false, reason: `This clone has no origin/${branch} yet.` };
  return withBoardOn(branch, sha, documentsAt(git, sha, { names: new Set(whole), joined: () => () => true }));
}

function withBoardOn(branch: string, tip: string, docs: Result<CommittedDocs>): Result<BoardBase> {
  if (!docs.ok) return docs;
  const { settings, problems, boardOff } = publishedSettings(docs.value);
  if (settings.board.record) return { ok: true, value: { tip, docs: docs.value, settings } };
  if (!boardOff) return { ok: false, reason: `Invalid ${SETTINGS_FILE} on ${branch}: ${problems.join("; ")}` };
  return { ok: false, reason: `The board is off here: ${boardOff} (${SETTINGS_FILE} on ${branch}).` };
}
