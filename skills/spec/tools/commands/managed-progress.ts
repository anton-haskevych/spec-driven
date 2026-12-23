import { type Reservation } from "../claims/managed";

type Tick = { action: "tick"; task: string; evidence?: string };
type Note = { action: "note"; note: string | null };
export interface ProgressTarget {
  spec: string;
  phase: string;
  expected: Reservation;
  phaseVersion: string;
}
export type ProgressRequest = (Tick | Note) & ProgressTarget;

