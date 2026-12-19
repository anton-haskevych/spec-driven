import { basename } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { SessionDoc } from "../sessions/session-doc";
import { treeWork, type TreeWork } from "../workspaces/changes";

// A document's counts are as of its last write: a push or a commit since then is only visible by looking.
// On this machine the tree is right here, so look; another machine's document stays as written.
export function withLocalWork(docs: readonly SessionDoc[], thisHost: string, worktreePaths: readonly string[], runner: Runner): SessionDoc[] {
  const counts = new Map<string, TreeWork>();
  return docs.map((doc) => {
    if (doc.host.toLowerCase() !== thisHost.toLowerCase() || (doc.ahead ?? 0) + (doc.edited ?? 0) === 0) return doc;
    const path = worktreePaths.find((candidate) => basename(candidate) === doc.tree);
    if (path === undefined) return doc;
    let work = counts.get(path);
    if (!work) {
      const result = treeWork(gitAt(path, runner));
      if (!result.ok) return doc;
      work = result.value;
      if (work.ahead !== undefined) counts.set(path, work);
    }
    const { ahead: _stale, edited: _staleEdited, ...rest } = doc;
    return { ...rest, ...work };
  });
}
