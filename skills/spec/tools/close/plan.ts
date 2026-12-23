import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { planSourceOf, planWriteProblem, type PlanSource, type SpecPlans } from "../plan/read-plans";
import { RECORD_REF } from "../record/layout";
import { gitRecordReadPort, readRecord, recordViewOf, type RecordReadPort } from "../record/read";
import { pendingBoardChange } from "./board";
import { CLOSE_FETCH_TIMEOUT_MS, type CloseScope } from "./gather";

interface ClosePlan {
  plans: SpecPlans & Pick<PlanSource, "record">;
  readBoard: CloseScope["readBoard"];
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
    const port = request.read ?? gitRecordReadPort(git, CLOSE_FETCH_TIMEOUT_MS);
    if (!port && fetch) return { ok: false, reason: "can't locate the board on origin" };
    const record = port ? readRecord(port, { from: fetch ? "origin" : "clone", now }) : { kind: "none" } as const;
    const plans = planSourceOf(record);
    if (record.kind === "read" && !record.live && (fetch || plans.isJoined(spec))) {
      return { ok: false, reason: `only a cached board plan is available for ${spec}` };
    }
    const problem = planWriteProblem(projectDir, plans, spec);
    if (problem) return { ok: false, reason: problem };
    const view = recordViewOf(record);
    const expected = view?.tip.kind === "at" ? view.tip.sha : undefined;
    const readBoard: CloseScope["readBoard"] = () => {
      if (fetch && !stillCurrent(git, expected)) {
        return { ok: false, reason: "the board changed or couldn't be verified on origin during close-check" };
      }
      return pendingBoardChange(git, spec, fetch ? view : undefined);
    };
    return { ok: true, value: { plans, readBoard } };
  } catch {
    return { ok: false, reason: "can't read the board plan" };
  }
}

function stillCurrent(git: Git, expected: string | undefined): boolean {
  const listing = git.out(["ls-remote", "--refs", "origin", RECORD_REF], { ...NETWORK, timeoutMs: CLOSE_FETCH_TIMEOUT_MS });
  return listing.ok && listing.value === (expected ? `${expected}\t${RECORD_REF}` : "");
}
