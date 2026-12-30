import type { BoardInputs } from "../board/inputs";
import type { Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import { HEADS } from "../sync/fetch";
import { remoteRefs } from "../sync/remote-refs";
import { fromHub } from "../workspaces/clone-hub";
import type { OriginBranches } from "./origin-branches";

const NOT_LISTED = { ok: false, reason: "origin's branches were not listed yet" } as const;

// Origin as the last round listed it, for whoever only wants to see what a start would meet.
export function listedOrigin(git: Git, prs: BoardInputs["prs"]): OriginBranches {
  const refs = fromHub(git, remoteRefs), listed = refs?.ok && refs.value.readAt ? refs.value.tips : undefined;
  return {
    names: () => listed ? { ok: true, value: [...listed.keys()].flatMap((ref) => ref.startsWith(HEADS) ? [ref.slice(HEADS.length)] : []) } : NOT_LISTED,
    tip(branch) {
      const tip = listed?.get(HEADS + branch);
      if (tip === undefined) return NOT_LISTED;
      return hasCommit(git, tip) ? { ok: true, value: tip } : { ok: false, reason: "its newest commit is not on this computer yet" };
    },
    prs: async () => prs === "local" ? { ok: false, reason: "PRs were not read" } : prs,
  };
}
