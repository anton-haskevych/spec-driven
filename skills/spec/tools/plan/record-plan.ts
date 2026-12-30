import { phaseCommandName } from "../record/change-words";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SpecFolder } from "../core/spec-folders";
import { phaseFileText } from "../phases/template";
import { serializeDoc } from "../record/document";
import { viewOfTexts, type RecordView } from "../record/view";
import type { Saving } from "../record/unsent";
import type { RecordPlan } from "../record/write";
import type { PhaseDoc } from "./docs/phase-doc";
import { phaseDocPath, questionDocPath, specDocPath } from "./kinds";
import type { ChangeSeen } from "./ops/change";
import type { PlanCommand } from "./plan-intents";
import type { PhaseOutcome } from "./phase-writer";
import { NO_ORIGIN, saveRecordChange, storeRefusal, type RecordWorld } from "./record-send";
import type { JoinedPlan } from "./state-source";

// The intent as it is saved, and its plan watched through `see`.
export interface PlannedIntent {
  command: PlanCommand;
  args: object;
  saving?: Saving;
  // Its arguments once the plan gave the new phases their numbers.
  settled?(added: PhaseDoc[]): object;
  plan(see: (seen: ChangeSeen) => void): RecordPlan;
}

// A plan change or a phase's state. It is first planned against the record this command read, so a request that can't
// hold says so (`phase <action>: …`) before anything is saved.
export async function recordPlanCommand(world: RecordWorld, spec: SpecFolder, joined: JoinedPlan, intent: PlannedIntent, view?: RecordView): Promise<PhaseOutcome> {
  const { command } = intent;
  let local: ChangeSeen | undefined;
  const dryRun = intent.plan((seen) => (local = seen))(view ?? viewOfPlan(joined));
  if ("refused" in dryRun) return { kind: "invalid", reason: dryRun.refused };
  let seen: ChangeSeen | undefined;
  const written = await saveRecordChange(world, command, intent.args, intent.plan((each) => (seen = each)), { ...intent.saving, ...(intent.settled && { settledArgs: () => intent.settled!(seen?.added ?? []) }) });
  if (!written) return NO_ORIGIN;
  switch (written.kind) {
    case "saved":
      return { kind: "saved", line: withProse(spec, seen ?? local, command) };
    case "unchanged":
      return { kind: "unchanged", line: (seen ?? local)?.line ?? `${command}: nothing to change` };
    case "conflict":
    case "invalid":
    case "refused":
      return storeRefusal(written, `run phase ${phaseCommandName(command)} again`);
  }
}

function viewOfPlan(plan: JoinedPlan) {
  const name = plan.spec.name;
  const docs: [string, unknown][] = [
    [specDocPath(name), plan.spec],
    ...plan.phases.map((phase): [string, unknown] => [phaseDocPath(name, phase.id), phase]),
    ...(plan.questions ?? []).map((doc): [string, unknown] => [questionDocPath(name, doc.id), doc]),
  ];
  return viewOfTexts(new Map(docs.map(([path, doc]) => [path, serializeDoc(doc)])), { kind: "at", sha: "local" });
}

// A new phase's prose stays a file: its template, with the tasks left to the board.
function withProse(spec: SpecFolder, seen: ChangeSeen | undefined, command: string): string {
  const line = seen?.line ?? `${command}: done`;
  return [line, ...writtenProse(spec, seen?.added ?? [])].join("\n");
}

export function writtenProse(spec: SpecFolder, added: readonly PhaseDoc[]): string[] {
  const written = added.filter((phase) => writeProse(spec, phase));
  return written.length ? [`Wrote ${written.map((phase) => phase.file).join(", ")}: fill in the Goal, Outcome and files to touch, and commit.`] : [];
}

function writeProse(spec: SpecFolder, phase: PhaseDoc): boolean {
  const file = join(spec.dir, phase.file);
  if (existsSync(file)) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, phaseFileText({ id: phase.id, title: phase.title, edges: phase, onBoard: true }));
  return true;
}
