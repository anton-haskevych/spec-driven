import type { PlanIntents } from "../plan/plan-intents";

type Command = "task" | "set" | "move" | "add" | "split";
export type ManagedPlanRequest = { action: "plan"; expectedTip: string } & {
  [K in Command]: { command: K; intent: Parameters<PlanIntents[K]["plan"]>[0] }
}[Command];

