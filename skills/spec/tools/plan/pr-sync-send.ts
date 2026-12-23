import type { Env } from "../core/env";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { writeRecord, type StoreWrite } from "../record/write";
import { legacyEffect } from "../runtime/legacy-writer";
import { validateRecordDoc } from "./kinds";
import { prSyncPlan, type IsAncestor, type PrObserved } from "./pr-sync";
import type { JoinedPlan } from "./state-source";
import { recordWorld } from "./record-send";
import { upgradeIfBehind } from "./upgrade-send";

export interface PrSyncDeps {
  runner: Runner;
  env: Env;
  now: () => Date;
}

// A direct write, never queued: a pr command has just reached GitHub, and the next pr status or board load
// repeats a sync that didn't land. The lines returned are upgrade notes and a write that didn't land.
export async function recordPr(projectDir: string, joined: JoinedPlan, seen: PrObserved, command: string, deps: PrSyncDeps): Promise<string[]> {
  const result = await legacyEffect(projectDir, deps.runner, async () => {
    const spec = joined.spec.name;
    const world = recordWorld(projectDir, deps);
    if (world.identityProblem) return [`${command}: PR #${seen.number} not recorded: ${world.identityProblem}`];
    const notes = await upgradeIfBehind(world, projectDir, joined, deps.runner);
    if (!world.port) return [...notes, `${command}: PR #${seen.number} not recorded: this repo has no origin`];
    const written = await writeRecord(world.port, prSyncPlan([{ spec, seen }], gitAncestry(gitAt(projectDir, deps.runner))), { validate: validateRecordDoc });
    const failure = failureOf(written);
    return failure ? [...notes, `${command}: PR #${seen.number} not recorded on the board: ${failure}; the next pr status records it`] : notes;
  });
  return result.ok ? result.value : [`${command}: PR #${seen.number} not recorded on the board: ${result.reason}`];
}

export function gitAncestry(git: Git): IsAncestor {
  return (sha, of) => git.run(["merge-base", "--is-ancestor", sha, of]).code === 0;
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

