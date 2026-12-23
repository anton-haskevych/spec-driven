import type { ReleaseCheck } from "./read-release-contents";

// Why no PR is opened or prepared while phases of the shared branch are open.
export function unfinishedReleaseLines(check: ReleaseCheck): string[] {
  const phases = check.open.length === 1 ? `Phase ${check.open[0]} of ${check.spec} is` : `Phases ${check.open.join(", ")} of ${check.spec} are`;
  const next = check.release ? "A release was asked for and isn't sealed yet; the next crew tick goes on with it." : `To ship the finished work alone, the overseer asks for it: crew release --spec ${check.spec} --controller <current>`;
  return [...releaseLines(check), `${phases} still open. ${next}`];
}

// The check in the overseer's words: what would ship, what waits, or what is in the way.
function releaseLines({ branch, contents, pinned }: ReleaseCheck): string[] {
  switch (contents.kind) {
    case "eligible": {
      const at = pinned ? ` · ${branch} at ${pinned.head.slice(0, 7)}, compared with ${pinned.base.slice(0, 7)}` : "";
      const ships = contents.phases.map(({ id, commits }) => `${id} (${commits.map((sha) => sha.slice(0, 7)).join(", ")})`);
      return [`Finished and ready to ship: ${ships.join(", ")}${at}`, ...(contents.leftOut.length > 0 ? [`Left out, work kept: ${contents.leftOut.join(", ")}`] : [])];
    }
    case "blocked":
      return ["Not ready to ship:", ...contents.by.map(({ phase, reason }) => `- phase ${phase}: ${reason}`)];
    case "nothing-new":
      return ["Everything finished so far has already shipped."];
    case "reconcile":
      return [`Can't tell yet what would ship: ${contents.reason}${contents.lane ? ` · lane ${contents.lane}` : ""}`];
  }
}
