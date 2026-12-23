import type { ConfirmedClaim } from "./claim-store";

// Who works on a phase, as this computer's hub keeps it.
export interface ClaimRow extends Omit<ConfirmedClaim, "sha"> {
  project: string;
  cwd: string;
  branch?: string;
  takenAt: string;
  // The commit its ref on origin points to. Without one nobody knows whether origin has it.
  sha?: string;
  // Its ref is being deleted. Its worker can't come back meanwhile.
  releasing?: true;
}
