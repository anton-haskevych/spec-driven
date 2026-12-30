import type { Env } from "../core/env";
import type { Seamed } from "../core/git-seams";
import { gitAt } from "../core/git";
import type { MainLanding } from "../core/land-on-main";
import { landSpecField, type SpecFieldEdit } from "../core/land-spec-field";
import type { Runner } from "../core/run";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { COVERAGE_WRITER } from "../hub/schema";
import { EXPLICIT_STATUS, FIELD_COMMAND, fieldPlan, setsOpenStatus, type FieldIntent } from "../plan/ops/field";
import { readPlansAt, planWriteProblem } from "../plan/read-plans";
import { currentSpecLayout, FIELDS_LAYOUT } from "../record/layout";
import { asSaved, recordWorld, saveRecordChange, storeRefusal } from "../plan/record-send";
import { upgradeIfBehind } from "../plan/upgrade-send";

export interface FieldWriteDeps extends Seamed {
  runner: Runner;
  env: Env;
  now: () => Date;
}

export function systemFieldDeps(runner: Runner): FieldWriteDeps {
  return { runner, env: process.env, now: () => new Date() };
}

export type FieldWritten =
  | { kind: "landed"; sha: string; notes: string[] }
  | { kind: "saved"; notes: string[] }
  | { kind: "unchanged"; notes: string[] }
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
    if (plans.record.kind !== "read" || plans.pending || !currentSpecLayout(joined.spec.layout))
      return { kind: "refused", reason: "verify the current board layout and reconcile pending changes first", notes: [] };
    if ((joined.spec[intent.key] ?? null) !== intent.expected)
      return { kind: "refused", reason: `${intent.spec} ${intent.key} changed since it was read; read it again`, notes: [] };
  }
  const world = recordWorld(projectDir, deps);
  const notes = await upgradeIfBehind(world, projectDir, joined, deps.runner);
  const change = intent.expected !== undefined || joined.spec.layout < FIELDS_LAYOUT
    ? intent : { ...intent, expected: joined.spec[intent.key] ?? null };
  const saving = setsOpenStatus(change) ? { needsWriter: COVERAGE_WRITER } : undefined;
  const command = change.key === "status" ? EXPLICIT_STATUS : FIELD_COMMAND;
  const written = await saveRecordChange(world, command, change, fieldPlan(change, command), saving);
  if (!written) return { kind: "refused", reason: "this repo has no origin; the board's record lives there", notes };
  if (written.kind === "saved" || written.kind === "unchanged") return { kind: written.kind, notes };
  return { kind: "refused", reason: storeRefusal(written, "run it again").reason, notes };
}

// The same field of a spec whose plan is in files.
export async function landFileField(projectDir: string, runner: Runner, edit: SpecFieldEdit): Promise<MainLanding<SpecFieldEdit>> {
  const branch = defaultBranch(projectDir, runner);
  return branch ? landSpecField(gitAt(projectDir, runner), branch, edit) : { kind: "failed", reason: NO_DEFAULT_BRANCH };
}

// A saved change has no commit yet.
export const shaPart = (sha: string | undefined) => sha === undefined ? "" : ` (${sha})`;

// One line per outcome, after any upgrade notes: `<command>: …`.
export function fieldLine(command: string, written: FieldWritten, landed: (sha?: string) => string, already: string): string {
  const last =
    written.kind === "landed"
      ? landed(written.sha.slice(0, 7))
      : written.kind === "saved"
        ? asSaved(landed())
        : written.kind === "unchanged"
          ? `${command}: ${already}`
          : `${command}: refused, nothing written. ${written.reason}`;
  return [...written.notes, last].join("\n");
}
