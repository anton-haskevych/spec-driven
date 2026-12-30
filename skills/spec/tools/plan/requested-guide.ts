import { gitAt } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { Runner } from "../core/run";
import { diskReader } from "../core/spec-docs";
import type { SpecFolder } from "../core/spec-folders";
import { knownDefaultBranch } from "../mainline/default-branch";
import { newestMain } from "../mainline/newest-main";
import { sharedMain } from "../sync/shared";
import { mergeRequests, readRequested, type ReadRequests, type Requests } from "./requested";

const GUIDE = "CLAUDE.md";
const UNREADABLE: ReadRequests = { requests: {}, problems: ["it can't be read"] };

// What a spec's guide asks for, from this checkout and the newest main known here. An old checkout takes nothing away that main
// declared since, and an edit here counts before it is published.
export function requestsOf(root: string, folder: SpecFolder, runner: Runner): Requests {
  const text = diskReader(folder.dir)(GUIDE), here = text === undefined ? UNREADABLE : readRequested(text);
  const git = gitAt(root, runner), inSpec = gitAt(folder.dir, runner), branch = knownDefaultBranch(git);
  const main = branch && newestMain(git, branch, sharedMain(git), hasCommit).sha;
  if (!main) return here.requests;
  const at = (commit: string) => {
    const shown = inSpec.out(["show", `${commit}:./${GUIDE}`], { env: { GIT_NO_LAZY_FETCH: "1" } });
    return shown.ok ? readRequested(shown.value) : UNREADABLE;
  };
  const parted = git.out(["merge-base", "HEAD", main]);
  return mergeRequests(parted.ok ? at(parted.value).requests : {}, [here, at(main)]);
}
