import { fullCommit } from "../../core/commit";
import { isCalendarDay } from "../../core/schedule";
import { blobVersion } from "../../record/document";
import type { RecordPlan } from "../../record/write";
import type { PhaseDoc } from "../docs/phase-doc";
import { protectTracking } from "../live-candidates";
import { phaseStatePlan, type ChangeSeen } from "./change";
import type { DeployedIntent } from "./phase-state";

export interface Confirmation extends DeployedIntent {
  coverage: string;
  pr?: string;
  merge?: string;
  gate?: string;
}

export function releaseCoverage({ code, tasks, merges }: PhaseDoc): string {
  return blobVersion(JSON.stringify([code, tasks, merges?.map(({ number, head, mergedSha, tasks }) => [number, head, mergedSha, tasks])]));
}

export function confirmRelease(intent: Confirmation, see?: (seen: ChangeSeen) => void): RecordPlan {
  const { spec, phase, day, coverage, pr, merge, gate } = intent;
  const edit = phaseStatePlan(spec, "confirm release", phase, current => {
    if (current.deployed) return { unchanged: `Phase ${phase} is already marked deployed` };
    if (!isCalendarDay(day) || releaseCoverage(current) !== coverage) return { refused: "release coverage changed, confirm the current work", final: true };
    if (!gate && !merge && !pr) {
      if (!current.tasks.length || current.tasks.some(t => !t.done || t.unpushed)) return { refused: `Phase ${phase} is not finished and pushed` };
      return { phase: { ...current, deployed: day }, line: `Phase ${phase} marked deployed ${day}` };
    }
    const matches = current.merges?.filter(item => String(item.number) === pr && item.mergedSha === merge);
    if (!matches?.length || !gate?.trim() || !merge || !fullCommit(merge)) return { refused: "the gate needs a verified PR and merge commit" };
    if (matches.every(item => item.passedGate === gate)) return { unchanged: `Gate ${gate} already recorded for #${pr}` };
    const merges = current.merges!.map(item => matches.includes(item) ? { ...item, passedGate: gate } : item);
    return { phase: { ...current, merges }, line: `Gate ${gate} passed for #${pr} · Phase ${phase}` };
  }, see);
  return view => {
    const change = edit(view);
    if ("ops" in change && gate) protectTracking(view, [spec], change.ops);
    return change;
  };
}
