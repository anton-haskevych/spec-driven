import { type ProgressTarget } from "./managed-progress";

type Verify = { action: "verify-phase" };
type Deployed = { action: "deployed"; day: string };
export type CompletionRequest = ProgressTarget & { recordHead: string } & (Verify | Deployed);

