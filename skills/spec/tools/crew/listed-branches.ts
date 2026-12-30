import type { BoardInputs } from "../board/inputs";
import type { Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import { HEADS } from "../sync/fetch";
import { remoteRefs } from "../sync/remote-refs";
import { fromHub } from "../workspaces/clone-hub";
import type { OriginBranches, OriginTips } from "./origin-branches";

const NOT_LISTED = { ok: false, reason: "origin's branches were not listed yet" } as const;
export const NOT_HERE = "its newest commit is not on this computer yet";

const listedIn = (git: Git) => {
  const refs = fromHub(git, remoteRefs);
  return refs?.ok && refs.value.readAt ? refs.value.tips : undefined;
};

// Origin as the last round listed it, for whoever only wants to see what a start would meet. A round lists no claims here:
// those are on the board that the caller has.
export function listedTips(git: Git, listed = listedIn(git)): OriginTips {
  return {
    tip(branch) {
      if (!listed) return NOT_LISTED;
      const tip = listed.get(HEADS + branch);
      if (tip === undefined) return { ok: false, reason: "origin has no branch " + branch };
      return hasCommit(git, tip) ? { ok: true, value: tip } : { ok: false, reason: NOT_HERE };
    },
    tips: (refs) => listed ? { ok: true, value: new Map(refs.flatMap((ref) => listed.has(ref) ? [[ref, listed.get(ref)!]] : [])) } : NOT_LISTED,
  };
}

export function listedOrigin(git: Git, prs: BoardInputs["prs"]): OriginBranches {
  const listed = listedIn(git);
  return {
    tip: listedTips(git, listed).tip,
    names: () => listed ? { ok: true, value: [...listed.keys()].flatMap((ref) => ref.startsWith(HEADS) ? [ref.slice(HEADS.length)] : []) } : NOT_LISTED,
    prs: async () => prs === "local" ? { ok: false, reason: "PRs were not read" } : prs,
  };
}
