import type { Holder } from "./holder";
import { isRecord, stringField } from "../core/frontmatter";
import { isLegacyClaimRecord } from "./document";

// Who works on a phase and where.
export interface Claim {
  spec: string;
  phase: string;
  sessionId: string;
  sessionName?: string;
  workspace: string;
  branch?: string;
  claimedAt: string;
  // The session this claim was taken over from, so that session's release can say who took it.
  takenFrom?: string;
}

export function claimFromRecord(data: unknown): Claim | undefined {
  if (!isRecord(data) || !isLegacyClaimRecord(data)) return undefined;
  const [spec, phase, sessionId, workspace, claimedAt] = ["spec", "phase", "sessionId", "workspace", "claimedAt"].map((key) => stringField(data, key));
  if (!spec || !phase || !sessionId || !workspace || !claimedAt) return undefined;
  const sessionName = stringField(data, "sessionName");
  const branch = stringField(data, "branch");
  const takenFrom = stringField(data, "takenFrom");
  return { spec, phase, sessionId, ...(sessionName ? { sessionName } : {}), workspace, ...(branch ? { branch } : {}), claimedAt, ...(takenFrom ? { takenFrom } : {}) };
}

export const revisionHolder = { user: "spec-driven", host: "revision.invalid" };
export const revisionWorkspace = "spec-driven:published-revision";

// This claim exists only in the same atomic push as the result. Anyone who sees it can
// replace it with an exact lease, even when its author never got the answer.
export function publishedRevision(id: string, folder: string, who: Holder) {
  return who.user === revisionHolder.user && who.host === revisionHolder.host && folder === revisionWorkspace &&
    /^revision-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
}
