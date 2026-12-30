import type { Bucket, Check } from "./types";

export type Verdict =
  | { kind: "green"; passed: number; skipped: number }
  | { kind: "waiting"; running: Check[]; queued: Check[] }
  | { kind: "red"; failed: Check[] }
  | { kind: "cancelled"; cancelled: Check[] }
  | { kind: "none"; reason: "no-checks" | "skipped" }
  | { kind: "none"; reason: "required"; unmet: UnmetCheck[] };

export interface UnmetCheck {
  name: string;
  state: "missing" | "skipped";
}

// What a project's settings say about its checks (`checks.external`, `checks.required`).
export interface CheckRules {
  // Never blocks a merge.
  isExternal: (check: Check) => boolean;
  // Exact names that must have passed before a PR is green.
  required: readonly string[];
}

export type VerdictKind = Verdict["kind"];

// The one answer to "is this PR green?", for pr status, pr wait and the board.
// `checks` must already hold one row per workflow + name (rollupToChecks), so a cancelled row has no newer run.
export function checksVerdict(checks: readonly Check[], { isExternal, required }: CheckRules): Verdict {
  const counted = checks.filter((check) => !isExternal(check));
  const inBucket = (bucket: Bucket) => counted.filter((check) => check.bucket === bucket);
  const failed = inBucket("fail");
  if (failed.length > 0) return { kind: "red", failed };
  const cancelled = inBucket("cancel");
  if (cancelled.length > 0) return { kind: "cancelled", cancelled };
  const running = inBucket("running");
  const queued = inBucket("queued");
  if (running.length + queued.length > 0) return { kind: "waiting", running, queued };
  const unmet = required.flatMap((name) => unmetCheck(name, counted));
  if (unmet.length > 0) return { kind: "none", reason: "required", unmet };
  if (counted.length === 0) return { kind: "none", reason: "no-checks" };
  const passed = inBucket("pass").length;
  return passed > 0 ? { kind: "green", passed, skipped: inBucket("skipping").length } : { kind: "none", reason: "skipped" };
}

// Asked once nothing failed, was cancelled or is unfinished. Two workflows can share a check name: each has to pass.
function unmetCheck(name: string, checks: readonly Check[]): UnmetCheck[] {
  const rows = checks.filter((check) => check.name === name);
  if (rows.length === 0) return [{ name, state: "missing" }];
  return rows.every((check) => check.bucket === "pass") ? [] : [{ name, state: "skipped" }];
}

export function unmetText(unmet: readonly UnmetCheck[]): string {
  return unmet.map(({ name, state }) => `${name} ${state}`).join(", ");
}

// `external` holds globs. A check that is also required still blocks.
export function checkRules({ external, required }: { external: readonly string[]; required: readonly string[] }): CheckRules {
  const globs = external.map((pattern) => new Bun.Glob(pattern));
  return { required, isExternal: (check) => !required.includes(check.name) && globs.some((glob) => glob.match(check.name)) };
}
