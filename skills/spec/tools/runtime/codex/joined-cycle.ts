import type { Reservation } from "../../claims/managed";
import { type InstalledCycleRequest } from "./installed-cycle";

type Handoff = Extract<InstalledCycleRequest, { action: "handoff" }>;
type Base = Omit<Handoff, "action" | "head" | "plan">;
export type JoinedCycleRequest = Base & { action: "publish" | "reconcile"; phaseVersion: string; expected: Reservation };


