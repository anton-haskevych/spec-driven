import { APP_NAMES } from "../../runtime/identity";
import type { CloudDestination } from "./cloud-destination";
import type { CrewRun, Worker } from "./crews";

export interface CloudRefill extends CloudDestination {
  limit: number | "uncapped";
}

type Policy = Pick<CrewRun, "cloudWorkers" | "cloudRefill">;

export function validRefill(value: unknown): value is CloudRefill {
  if (!value || typeof value !== "object" || !("host" in value) || !("home" in value) || !("limit" in value)) return false;
  return typeof value.host === "string" && ["codex", "claude"].includes(value.host)
    && typeof value.home === "string" && !!value.home.trim()
    && (value.limit === "uncapped" || (typeof value.limit === "number" && Number.isSafeInteger(value.limit) && value.limit > 0));
}

export function cloudLimit({ cloudRefill, cloudWorkers }: Policy): number {
  if (cloudRefill === "invalid") return 0;
  if (!cloudRefill) return cloudWorkers ?? 0;
  return cloudRefill.limit === "uncapped" ? Infinity : cloudRefill.limit;
}

export function refillDestination(run: Policy): CloudDestination | undefined {
  if (run.cloudRefill === "invalid") return;
  return run.cloudRefill;
}

export function refillText(run: Policy, busy?: number): string {
  if (run.cloudRefill === "invalid") return "cloud refills blocked · unreadable request, set the cloud choice again or turn it off";
  const limit = cloudLimit(run);
  if (!limit) return run.cloudWorkers === undefined ? "" : "cloud refills off";
  const host = refillDestination(run)?.host ?? "claude";
  const count = limit === Infinity ? `uncapped cloud workers${busy === undefined ? "" : ` (${busy} active)`}`
    : `${busy === undefined ? "" : `${busy} of `}${limit} cloud worker${limit === 1 ? "" : "s"}`;
  return count + " · " + APP_NAMES[`${host}-cloud`];
}

export function changedRefill(run: Policy, worker: Worker): string | undefined {
  if (!worker.cloud?.filled) return;
  const destination = refillDestination(run);
  if (worker.host !== (destination?.host ?? "claude") || worker.cloud.profile?.home !== destination?.home)
    return "the requested cloud destination changed";
}
