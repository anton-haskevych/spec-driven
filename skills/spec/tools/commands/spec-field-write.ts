import type { BoardBinding } from "../sessions/board-writer";
import type { Env } from "../core/env";
import type { Seamed } from "../core/git-seams";
import type { Runner } from "../core/run";
import { FIELD_COMMAND, fieldPlan, type FieldIntent } from "../plan/ops/field";
import { readPlansAt, planWriteProblem } from "../plan/read-plans";
import { currentSpecLayout, FIELDS_LAYOUT } from "../record/layout";
import { recordWorld, sendRecordIntent } from "../plan/record-send";
import { upgradeIfBehind } from "../plan/upgrade-send";

export interface FieldWriteDeps extends Seamed, BoardBinding {
  runner: Runner;
  env: Env;
  now: () => Date;
}

export function systemFieldDeps(runner: Runner): FieldWriteDeps {
  return { runner, env: process.env, now: () => new Date() };
}

export type FieldWritten =
  | { kind: "landed"; sha: string; notes: string[] }
  | { kind: "unchanged"; notes: string[] }
  | { kind: "queued"; pending: number; notes: string[] }
  | { kind: "refused"; reason: string; notes: string[] };

// A joined spec's field is a record write; `undefined` means the spec is in files and the caller lands on main.
// A record on a newer layout may hold the field: landing it on main would hide it, so it refuses.
export async function writeJoinedField(projectDir: string, intent: FieldIntent, deps: FieldWriteDeps): Promise<FieldWritten | undefined> {
  const plans = readPlansAt(projectDir, deps, deps.now());
  const problem = planWriteProblem(projectDir, plans, intent.spec);
  if (problem) return { kind: "refused", reason: problem, notes: [] };
  const joined = plans.joined(intent.spec);
  if (!joined) return undefined;
  if (intent.expected !== undefined) {
    if (plans.record.kind !== "read" || !plans.record.live || plans.pending || !currentSpecLayout(joined.spec.layout))
      return { kind: "refused", reason: "verify the current board layout and reconcile pending changes first", notes: [] };
    if ((joined.spec[intent.key] ?? null) !== intent.expected)
      return { kind: "refused", reason: `${intent.spec} ${intent.key} changed since it was read; read it again`, notes: [] };
  }
  const world = recordWorld(projectDir, deps);
  const notes = await upgradeIfBehind(world, projectDir, joined, deps.runner);
  const change = intent.expected !== undefined || joined.spec.layout < FIELDS_LAYOUT
    ? intent : { ...intent, expected: joined.spec[intent.key] ?? null };
  const written = await sendRecordIntent(world, FIELD_COMMAND, change, fieldPlan(change));
  if (!written) return { kind: "refused", reason: "this repo has no origin; the board's record lives there", notes };
  switch (written.kind) {
    case "landed":
      return { kind: "landed", sha: written.tip, notes };
    case "unchanged":
      return { kind: "unchanged", notes };
    case "queued":
      return { kind: "queued", pending: written.pending, notes };
    case "refused":
    case "failed":
      return { kind: "refused", reason: written.reason, notes };
    case "invalid":
      return { kind: "refused", reason: written.problems.join("; "), notes };
    case "conflict":
      return { kind: "refused", reason: `${written.path} changed while it was written; run it again`, notes };
  }
}

// One line per outcome, after any upgrade notes: `<command>: …`.
export function fieldLine(command: string, written: FieldWritten, landed: (sha: string) => string, already: string): string {
  const last =
    written.kind === "landed"
      ? landed(written.sha.slice(0, 7))
      : written.kind === "unchanged"
        ? `${command}: ${already}`
        : written.kind === "queued"
          ? `${command}: kept on this machine (origin unreachable); ${written.pending} ${written.pending === 1 ? "change" : "changes"} not shared yet`
          : `${command}: refused, nothing written. ${written.reason}`;
  return [...written.notes, last].join("\n");
}
