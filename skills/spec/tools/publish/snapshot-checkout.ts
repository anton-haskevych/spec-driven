import { fastForward } from "../core/fast-forward";
import type { Save } from "./save-attempt";
import { commitAt, requireValue } from "./save-scope";
import { containsCommit } from "./save-send";

export function mergeIntoCheckout(save: Save, target: string) {
  const { state, git } = save;
  const head = commitAt(git);
  if (head !== target) {
    save.check(state.source);
    const result = fastForward(git, target);
    if (!result.ok) throw Error("snapshot merge failed: " + result.reason);
  }
  save.check(target);
}

export function mergeSnapshotBack(save: Save, snapshot: string): string {
  const { state, git } = save;
  if (!state.merge) {
    save.check();
    const tree = requireValue(git.out(["rev-parse", state.source + "^{tree}"]));
    const head = commitAt(git);
    if (head !== state.source) {
      // Earlier versions could merge before saving the local commit ID.
      const proof = requireValue(git.out(["--no-replace-objects", "show", "-s", "--format=%T %P", head]));
      if (proof !== [tree, state.source, snapshot].join(" ")) throw Error("checkout changed since publication");
      state.merge = head;
    } else {
      state.merge = requireValue(git.out(["commit-tree", tree, "-p", state.source, "-p", snapshot, "-m", "Merge document snapshot " + snapshot]));
    }
    save.record();
  }
  mergeIntoCheckout(save, state.merge);
  if (!containsCommit(git, state.merge, snapshot)) throw Error("snapshot absent from branch");
  return state.merge;
}
