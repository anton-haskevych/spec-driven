import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { CommittedDocs } from "../core/spec-docs";
import { documentsAt } from "../mainline/main-documents";
import { publishedSettings, SETTINGS_FILE, type ProjectSettings } from "../playbook/settings";
import { pinDefault } from "../publish/snapshot";

export interface BoardBase {
  tip: string;
  settings: ProjectSettings;
  docs: CommittedDocs;
}

// The switch is read from the default branch, so a tree cut before it was turned on agrees.
export function boardBase(git: Git, branch: string, neverQueued: string): Result<BoardBase> {
  const tip = pinDefault(git, branch);
  if (!tip.ok) return { ok: false, reason: `Can't reach origin (${tip.reason}); ${neverQueued} is never queued, so run it again when origin answers.` };
  const docs = documentsAt(git, tip.value);
  if (!docs.ok) return docs;
  const { settings, problems, boardOff } = publishedSettings(docs.value);
  if (!settings.board.record) {
    if (!boardOff) return { ok: false, reason: `Invalid ${SETTINGS_FILE} on ${branch}: ${problems.join("; ")}` };
    return { ok: false, reason: `The board is off here: ${boardOff} (${SETTINGS_FILE} on ${branch}).` };
  }
  return { ok: true, value: { tip: tip.value, docs: docs.value, settings } };
}
