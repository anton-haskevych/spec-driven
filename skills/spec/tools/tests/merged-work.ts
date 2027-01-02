import { createHash } from "node:crypto";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { prDocPath } from "../plan/kinds";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

// Specs whose PR GitHub merged, each for another reason why a settle has something or nothing to do with it.
export type Work =
  // The board still calls its PR open.
  | "merged"
  // Main of this clone doesn't have its merge yet.
  | "ahead"
  // The commit of its task is beside the PR, in no clone here, or on top of the PR with code of its own.
  | "beside" | "missing" | "stacked"
  // Its PR's commits come with a fetch of the PR.
  | "elsewhere"
  // Proven for three phases, and a person has to release it.
  | "held"
  // Released long ago.
  | "done";

export const MERGED_AT = "2026-12-20T10:00:00Z";
export const ROOT = commit("root");
export const MANUAL = "infra/**";

export interface MergedWork {
  spec: string;
  number: number;
  head: string;
  merge: string;
  work: string;
  onMain: boolean;
  parents: [string, string[]][];
  // What a commit changed.
  files: [string, string[]][];
  docs: Record<string, unknown>;
}

function commit(name: string) {
  return createHash("sha1").update(name).digest("hex");
}

export function mergedWork(kind: Work, number: number): MergedWork {
  const spec = `${kind}-${number}`, branch = `feat/${spec}`;
  const head = commit(`${spec} head`), merge = commit(`${spec} merge`), work = commit(`${spec} work`);
  const isProven = kind === "held" || kind === "done";
  const phases = (kind === "held" ? ["1", "2", "3"] : ["1"]).map((id): PhaseDoc => phaseDoc({
    id, tasks: [task({ id: `${id}.1`, done: true, evidence: `${work} on origin/${branch}` })],
    ...(isProven && { merges: [{ number, head, mergedSha: merge, tasks: [`${id}.1`] }] }),
    ...(kind === "done" && { deployed: "2026-12-20" }),
  }));
  const pr = prDoc({ group: "default", branch, number, headRefOid: head, ...(kind === "merged" ? { state: "open" } : { state: "merged", mergedAt: MERGED_AT.slice(0, 10), mergedSha: merge }) });
  const isInPr = kind !== "beside" && kind !== "stacked" && kind !== "missing";
  return {
    spec, number, head, merge, work, onMain: kind !== "ahead",
    parents: kind === "elsewhere" ? [] : [[head, isInPr ? [work] : [ROOT]], ...(kind === "missing" ? [] : [[work, [kind === "stacked" ? head : ROOT]] satisfies [string, string[]]])],
    files: [[merge, [kind === "held" ? "infra/queue.ts" : "src/app.ts"]], [work, ["src/app.ts"]]],
    docs: { ...joinedDocs(spec, phases, { layout: 4, status: kind === "done" ? "done" : "active" }), [prDocPath(spec, "default")]: pr },
  };
}

// The PR in the JSON of `gh pr list`.
export const listedPr = ({ spec, number, head, merge }: MergedWork) => ({
  number, headRefName: `feat/${spec}`, headRefOid: head, state: "MERGED", isDraft: false, baseRefName: "main", isCrossRepository: false, mergeCommit: { oid: merge }, mergedAt: MERGED_AT,
});
