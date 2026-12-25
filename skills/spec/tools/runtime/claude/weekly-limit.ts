import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { readTextIfExists } from "../../core/files";
import { isRecord } from "../../core/frontmatter";
import { howLongAgo } from "../../core/how-long-ago";
import { parseJson } from "../../core/json";
import type { AsyncRunner } from "../../core/run";
import { claudeHomeEnv, defaultClaudeHome } from "../../sessions/live";

// How much of the week's Claude limit is used, from Claude Code's own cache. It may change its shape or be missing at any
// time, and then nobody knows.

export interface WeeklyLimit { usedPercent: number; readAt: number }

const DAY_MS = 24 * 60 * 60_000;

// With a folder of its own Claude keeps the file in there, and beside its usual folder otherwise.
const stateFile = (home: string) => home === defaultClaudeHome({}) ? join(homedir(), ".claude.json") : join(home, ".claude.json");

export function weeklyLimit(home: string, now: number): WeeklyLimit | undefined {
  try {
    return limitIn(parseJson(readTextIfExists(stateFile(home)) ?? ""), now);
  } catch {
    return undefined;
  }
}

// A limit nobody knows holds nobody back.
export const isLimitUsed = (percent: number, home: string, now: number): boolean => (weeklyLimit(home, now)?.usedPercent ?? 0) >= percent;

function limitIn(state: unknown, now: number): WeeklyLimit | undefined {
  const cached = isRecord(state) ? state.cachedUsageUtilization : undefined;
  const week = isRecord(cached) && isRecord(cached.utilization) ? cached.utilization.seven_day : undefined;
  if (!isRecord(cached) || !isRecord(week)) return undefined;
  const { fetchedAtMs: readAt } = cached, used = week.utilization_precise ?? week.utilization;
  if (typeof readAt !== "number" || typeof used !== "number" || readAt > now) return undefined;
  // Within a week it only grows, so until that is over even an old value says how much is used at least.
  const isOver = typeof week.resets_at === "string" ? !(Date.parse(week.resets_at) > now) : now - readAt >= DAY_MS;
  return isOver ? undefined : { usedPercent: Math.round(used), readAt };
}

const ANSWERS_WITHIN_MS = 20_000;

// Claude writes what it hears into that cache. It costs no tokens, and leaves no session behind.
export async function askForUsage(run: AsyncRunner["run"], home: string): Promise<void> {
  await run(["claude", "-p", "/usage", "--no-session-persistence", "--safe-mode"], { cwd: tmpdir(), env: claudeHomeEnv(home), timeoutMs: ANSWERS_WITHIN_MS });
}

export function weeklyLimitLine(limit: WeeklyLimit | undefined, now: number): string {
  if (!limit) return "Weekly Claude limit: not known";
  return `Weekly Claude limit: ${limit.usedPercent}% used, as of ${howLongAgo(limit.readAt, now)}`;
}
