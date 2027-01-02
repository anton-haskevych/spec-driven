import { sameHost } from "../sessions/same-host";
import type { Claim } from "./claim";
import type { Holder } from "./holder";

// Who works on a phase, as this computer's hub keeps it.
export interface ClaimRow {
  project: string;
  spec: string;
  phase: string;
  session: string;
  sessionName?: string;
  person: string;
  machine: string;
  cwd: string;
  branch?: string;
  takenAt: string;
  takenFrom?: string;
  // The commit its ref on origin points to. Absent: this repository has no origin, or origin doesn't have it yet.
  sha?: string;
  // Taken here, and origin doesn't have it yet (claims/unsent-claims.ts).
  unsent?: true;
  // Its ref is being deleted. Its worker can't come back meanwhile.
  releasing?: true;
}

export function claimOfRow({ spec, phase, session, sessionName, cwd, branch, takenAt, takenFrom }: ClaimRow): Claim {
  return { spec, phase, sessionId: session, ...(sessionName !== undefined && { sessionName }), workspace: cwd, ...(branch !== undefined && { branch }), claimedAt: takenAt, ...(takenFrom !== undefined && { takenFrom }) };
}

// The lease of whoever deletes its ref, and how long: longer than origin takes to answer, or to fail.
export const RELEASE_MS = 45_000;
export const releaseOf = ({ project, spec, phase }: Pick<ClaimRow, "project" | "spec" | "phase">) => `release ${project} ${spec} ${phase}`;

// Which commit's ref was last asked to go. That can still happen when nobody heard an answer.
export const deleteOf = ({ project, spec, phase }: Pick<ClaimRow, "project" | "spec" | "phase">) => `delete ${project} ${spec} ${phase}`;

export const holderOfRow = ({ person, machine }: ClaimRow): Holder => ({ user: person, host: machine });

export function heldBy(claim: Pick<ClaimRow, "session" | "machine" | "person">, owner: { session: string; host: string; person?: string }): boolean {
  return claim.session === owner.session && sameHost(claim.machine, owner.host) && (owner.person === undefined || claim.person === owner.person);
}
