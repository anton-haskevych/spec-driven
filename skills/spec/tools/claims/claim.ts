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
