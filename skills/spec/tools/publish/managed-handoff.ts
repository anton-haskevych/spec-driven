import type { Reservation } from "../claims/managed";

export interface HandoffRequest {
  spec: string;
  phase: string;
  expected: Reservation;
  head: string;
  defaultBranch: string;
  docs: "branch" | "main";
  plan: { kind: "files" } | { kind: "joined"; recordHead: string };
  note: string | null;
  approvedHeads?: { branch: string; main: string; board: string | null };
}

