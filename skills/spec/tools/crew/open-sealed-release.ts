import { headCommit, gitAt } from "../core/git";
import { dropSeal, savePrNumber } from "../plan/ops/release";
import type { PhaseDeps } from "../plan/phase-writer";
import { readRelease } from "../plan/release-request";
import { writeRelease } from "../plan/write-release";
import type { SealedOpening } from "../pr/actions/open";
import type { Env } from "../core/env";
import { checkReleaseAt } from "./read-release-contents";
import { unsentPush } from "./read-release-situation";
import { leadsTo, samePhases } from "./rules/release-step";

type OpeningDeps = Omit<PhaseDeps, "env"> & { env?: Env };

// The PR's worker opens exactly what the overseer sealed, from a folder that is at that commit.
export function sealedOpening(projectDir: string, spec: string, given: OpeningDeps): SealedOpening | { refused: string } | undefined {
  const deps: PhaseDeps = { ...given, env: given.env ?? {} };
  const git = gitAt(projectDir, deps.runner);
  const read = () => readRelease(projectDir, git, deps, spec);
  const { release, plan } = read();
  if (release === undefined) return undefined;
  if (release === "unread") return { refused: "origin didn't say whether a release was asked for. Try again when it answers" };
  const { sealed, id } = release;
  if (!sealed) return { refused: `a release of ${spec} was asked for and isn't sealed yet. The overseer's crew tick goes on with it, so end here` };
  const moves = { pushes: plan?.spec.specBranch?.pushes ?? [], attributed: plan?.spec.specBranch?.attributed ?? [] };
  return {
    phases: sealed.phases,
    accepts: (head) => leadsTo(sealed, moves, head),
    async lastLook() {
      const now = read();
      if (!now.plans || now.release === undefined || now.release === "unread" || now.release.id !== id || now.release.sealed?.head !== sealed.head)
        return { refused: "the release changed meanwhile. The overseer's next crew tick goes on with it" };
      const check = checkReleaseAt(projectDir, spec, deps, now.plans);
      if (!check?.pinned) return { refused: `the branch can't be checked (${check?.contents.kind === "reconcile" ? check.contents.reason : "no answer"}). Try again` };
      const { head } = check.pinned;
      const here = headCommit(git);
      const known = leadsTo(sealed, { pushes: now.plan?.spec.specBranch?.pushes ?? [], attributed: now.plan?.spec.specBranch?.attributed ?? [] }, head);
      if (known && (!here.ok || here.value !== head)) return { refused: `this folder is not at ${head.slice(0, 7)}, where ${sealed.branch} is on origin. Update it, or push the fix with spec.ts push` };
      if (!known && unsentPush(git, spec)) return { refused: "the last push isn't on the board yet. It is sent by itself, so try again in a moment" };
      if (known && check.contents.kind === "eligible" && samePhases(check.contents.phases, sealed.phases)) return { left: check.contents.dropped };
      // No PR was sent, so the seal can go and the request stays.
      const kept = await writeRelease(projectDir, deps, dropSeal(spec, id, sealed.head));
      return { refused: `what was checked at ${sealed.head.slice(0, 7)} is not what ${sealed.branch} holds any more${kept ? ` (and the seal could not be dropped: ${kept})` : ". The overseer's next crew tick checks it again"}. End here` };
    },
    opened: (number) => writeRelease(projectDir, deps, savePrNumber(spec, id, number)),
  };
}
