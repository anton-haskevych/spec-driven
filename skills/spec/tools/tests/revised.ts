import { applySteps, bindSteps } from "../plan/revision/steps";
import type { Plans } from "../plan/revision/transfer";

// A draft as its preview applies it.
export const revise = (plans: Plans, spec: string, changes: unknown[]): Plans => applySteps(plans, spec, bindSteps(plans, spec, changes)).next;
