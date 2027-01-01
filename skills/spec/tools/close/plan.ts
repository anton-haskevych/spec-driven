import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { planning } from "../plan/intents";
import { mergeTimesAt, planSourceOf, planWriteProblem, type PlanSource } from "../plan/read-plans";
import { waitingHere } from "../record/changes-here";
import { withUnsent } from "../record/with-unsent";
import { gitRecordReadPort, readRecord, recordViewOf, type RecordReadPort } from "../record/read";
import { pendingBoardChange } from "./board";
import type { RemoteFacts } from "./facts";

export interface ClosePlan {
  // As origin had it in the last look.
  plans: PlanSource;
  // With what this computer saved and didn't send yet, because a change that waits for a release is no undone work.
  shown: PlanSource;
  readBoard(): RemoteFacts["board"];
}

interface PlanRequest {
  projectDir: string;
  spec: string;
  fetch: boolean;
  now: Date;
  read?: RecordReadPort;
}

export function readClosePlan(git: Git, request: PlanRequest): Result<ClosePlan> {
  const { projectDir, spec, fetch, now } = request;
  try {
    const port = request.read ?? gitRecordReadPort(git);
    if (!port && fetch) return { ok: false, reason: "can't locate the board on origin" };
    const record = port ? readRecord(port, { from: fetch ? "hub" : "clone", now }) : { kind: "none" } as const;
    const mergedAt = mergeTimesAt(git), plans = planSourceOf(record, 0, mergedAt);
    if (record.kind === "read" && !record.live && !fetch && plans.isJoined(spec)) {
      return { ok: false, reason: `only a cached board plan is available for ${spec}` };
    }
    const problem = planWriteProblem(projectDir, plans, spec);
    if (problem) return { ok: false, reason: problem };
    const view = recordViewOf(record);
    const readBoard: ClosePlan["readBoard"] = () => pendingBoardChange(git, spec, fetch ? view : undefined);
    const saved = view ? waitingHere(git) : { ok: true as const, value: [] };
    if (!saved.ok) return saved;
    const shown = record.kind === "read" && saved.value.length ? planSourceOf({ ...record, view: withUnsent(record.view, saved.value, planning.planners, planning.validate) }, 0, mergedAt) : plans;
    return { ok: true, value: { plans, shown, readBoard } };
  } catch {
    return { ok: false, reason: "can't read the board plan" };
  }
}
