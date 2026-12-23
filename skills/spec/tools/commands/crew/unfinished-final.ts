import type { CrewDeps } from "../../crew/deps";
import { checkRelease } from "../../crew/read-release-contents";
import { unfinishedReleaseLines } from "../../crew/release-lines";
import { DEFAULT_PR_GROUP } from "../../plan/docs/pr-doc";
import { loadSpecLayout } from "../../pr/load-layout";
import type { CrewLaunchRequest } from "./launch-session";

// The final PR's worker is only started once every phase is done. An open PR keeps its worker, whatever was added since.
export function unfinishedFinal(root: string, request: CrewLaunchRequest, deps: CrewDeps): string | undefined {
  if (request.subCommand !== "babysit" || request.target.toLowerCase() !== DEFAULT_PR_GROUP) return undefined;
  const layout = loadSpecLayout(root, deps.runner, request.spec, { fetch: false, now: deps.now() });
  if (!layout?.finalPr?.phases.some((phase) => !phase.done)) return undefined;
  const check = checkRelease(root, request.spec, deps);
  return check && check.open.length > 0 && check.number === undefined ? ["crew launch: nothing started.", ...unfinishedReleaseLines(check)].join("\n") : undefined;
}
