export { previousTurn } from "./entry-success";
import { type SharedCycleRequest } from "./shared-cycle";
import { type SharedHandoffRequest } from "./shared-handoff";

type Step<T> = T extends unknown ? Omit<T, "runtime" | "claudeRoot" | "codexRoot"> & { executionPath: string } : never;
export type InstalledCycleRequest = Step<SharedCycleRequest | SharedHandoffRequest>;

