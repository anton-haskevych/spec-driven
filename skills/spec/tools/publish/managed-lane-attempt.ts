import { lstatSync } from "node:fs";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { gitCommonDir, stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";
import type { PreparedLane } from "./managed-lane";
import type { checkLane } from "./managed-lane-checks";
import type { LaneTips } from "./managed-lane-git";

export type CheckedLane = NonNullable<ReturnType<typeof checkLane>> & { to: LaneTips };
export type LaneQuestion = { kind: "question"; finalAnswer: string };
export interface LaneDecision {
  retry?: boolean;
  // A verified crew dispatch can be followed by another phase on the same lane.
  dispatch?: string;
  rejected?(attempt: string): void;
  authorize(proposal: CheckedLane): Promise<string | LaneQuestion | undefined>;
  approved(proposal: CheckedLane, approval: string): Promise<boolean>;
}

export function laneAttemptFile(common: string, branch: string, dispatch?: string) {
  if (dispatch !== undefined) branch = JSON.stringify([branch, dispatch]);
  return stateDirIn(common, "lane-attempt-" + Bun.CryptoHasher.hash("sha256", branch, "hex") + ".json");
}

function checked(value: unknown, prepared: PreparedLane): value is CheckedLane {
  if (!isRecord(value) || !isRecord(value.to) || typeof value.tree !== "string" || !fullCommit(value.tree)
    || !Array.isArray(value.results) || !value.results.length || !value.results.every(row => isRecord(row)
      && typeof row.gate === "string" && typeof row.task === "string" && row.code === 0
      && Array.isArray(row.argv) && row.argv.length && row.argv.every(arg => typeof arg === "string"))) return false;
  const { lane, spec, main } = value.to;
  return lane === prepared.request.head && spec === lane && typeof main === "string" && fullCommit(main)
    && (prepared.request.docs === "main" || main === prepared.tips.main);
}

export function laneAttempt(git: Git, branch: string, prepared: PreparedLane, decision: LaneDecision) {
  const common = gitCommonDir(git);
  if (!common.ok) return;
  const file = laneAttemptFile(common.value, branch, decision.dispatch) + (decision.retry ? ".retry" : "");
  const read = () => {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("unsafe lane intent");
    return readIfPresent(file);
  };
  let saved = read();
  const current = () => saved !== undefined && read() === saved;
  return {
    pending: saved !== undefined, current,
    rejected() {
      if (saved && current() && !decision.retry) decision.rejected?.(saved);
    },
    async reserve(proposal: CheckedLane) {
      const approval = await decision.authorize(structuredClone(proposal));
      if (!approval || saved !== undefined) return false;
      if (typeof approval !== "string") return approval;
      saved = JSON.stringify({ prepared, proposal, approval });
      return createExclusive(file, saved, crypto.randomUUID()) && current();
    },
    async confirm() {
      const prior = parseJson(saved ?? "");
      if (!isRecord(prior) || JSON.stringify(prior.prepared) !== JSON.stringify(prepared) || !checked(prior.proposal, prepared)
        || typeof prior.approval !== "string" || !prior.approval || !current()) return;
      if (await decision.approved(structuredClone(prior.proposal), prior.approval) && current()) return prior.proposal.to;
    },
  };
}
