import type { Env } from "../core/env";
import type { Runner } from "../core/run";
import { forSomebodyWaiting, writeRecord, type StoreWrite } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";
import type { Delivery } from "./docs/delivery-doc";
import { validateRecordDoc } from "./kinds";
import { gitAncestry, gitMergeEvidence } from "./merge-evidence";
import { mergeProofPlan } from "./merge-proof";
import { prSyncPlan, type PrObserved } from "./pr-sync";
import type { JoinedPlan } from "./state-source";
import { recordWorld } from "./record-send";
import { upgradeIfBehind } from "./upgrade-send";

// A merge touches every lane and phase it shipped, in one write.
export const PLAN_OPS = 500;

export interface PrSyncDeps {
  runner: Runner;
  env: Env;
  now: () => Date;
}

// A direct write, never queued: a pr command has just reached GitHub, and the next pr status or board load
// repeats a sync that didn't land. The lines returned are upgrade notes and a write that didn't land.
export async function recordPr(projectDir: string, joined: JoinedPlan, seen: PrObserved, command: string, deps: PrSyncDeps, delivery?: Delivery): Promise<string[]> {
  const result = await guardedWrite(async () => {
    const spec = joined.spec.name;
    const world = recordWorld(projectDir, deps);
    if (world.identityProblem) return [`${command}: PR #${seen.number} not recorded: ${world.identityProblem}`];
    const notes = await upgradeIfBehind(world, projectDir, joined, deps.runner);
    if (!world.port) return [...notes, `${command}: PR #${seen.number} not recorded: this repo has no origin`];
    const sync = prSyncPlan([{ spec, seen, ...(delivery && { delivery }) }], gitAncestry(world.git), undefined, world.defaultBranch);
    const written = await writeRecord(world.port, forSomebodyWaiting(sync), { validate: validateRecordDoc, maxOps: PLAN_OPS });
    const failure = failureOf(written);
    if (failure) return [...notes, `${command}: PR #${seen.number} not recorded on the board: ${failure}; the next pr status records it`];
    if (seen.state === "merged" && world.defaultBranch && seen.base === world.defaultBranch) {
      const proof = mergeProofPlan([{ spec, number: seen.number }], gitMergeEvidence(world.git, world.defaultBranch));
      const unproven = failureOf(await writeRecord(world.port, forSomebodyWaiting(proof), { validate: validateRecordDoc, maxOps: PLAN_OPS }));
      if (unproven) notes.push(`${command}: the merge of #${seen.number} is not on its phases yet: ${unproven}; the next board read tries again`);
    }
    return notes;
  });
  return result.ok ? result.value : [`${command}: PR #${seen.number} not recorded on the board: ${result.reason}`];
}

export function failureOf(written: StoreWrite): string | undefined {
  switch (written.kind) {
    case "landed":
    case "unchanged":
      return undefined;
    case "offline":
      return "origin unreachable";
    case "refused":
    case "failed":
      return written.reason;
    case "invalid":
      return written.problems.join("; ");
    case "conflict":
      return `${written.path} changed while it was written`;
  }
}

