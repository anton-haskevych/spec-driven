import { basename } from "node:path";
import { validClaimSha } from "../claims/remote-documents";
import { type Holder } from "../claims/remote-payload";
import type { PickupTarget } from "../commands/managed-pickup-plan";
import { type Git } from "../core/git";
import { loadSettings } from "../playbook/settings";
import type { RecordView } from "../record/view";
import { readSessionDoc, sameActor, sessionDocPath } from "../sessions/session-doc";
import type { SessionRef } from "./sessions";

export type Registration = { kind: "registered"; sha: string } | { kind: "skipped"; reason: "branch" | "board-off" };

export function editRegistration(
  git: Git, cwd: string, target: PickupTarget, own: SessionRef, holder: Holder, registration: Registration, view?: RecordView,
): boolean {
  const settings = loadSettings(cwd);
  if (settings.docs !== target.docs) return false;
  if (target.docs === "branch" || !settings.board.record)
    return registration.kind === "skipped" && registration.reason === (target.docs === "branch" ? "branch" : "board-off");
  const doc = readSessionDoc(view?.doc(sessionDocPath(own))).doc;
  return registration.kind === "registered" && validClaimSha(registration.sha) && !!doc && view?.tip.kind === "at"
    && git.out(["--no-replace-objects", "merge-base", "--is-ancestor", registration.sha, view.tip.sha]).ok
    && sameActor(doc, { ref: own, host: holder.host }) && doc.who === holder.user && doc.mode === "execute"
    && doc.tree === basename(cwd) && doc.branch === target.branch && doc.spec === target.spec;
}

