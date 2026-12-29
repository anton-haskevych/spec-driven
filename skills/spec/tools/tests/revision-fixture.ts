import { realpathSync } from "node:fs";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeCheckout, joinDeps } from "./command-deps";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles, withSettings, type Tree } from "./tree";

export function revisionFixture(tree: Tree) {
  withSettings(tree);
  tree.write(".git/HEAD", "");
  const commonDir = join(realpathSync(tree.root), ".git");
  const onOrigin = { listed: "", commits: "", asked: 0 };
  const checkout = fakeCheckout({ commonDir, answers: [
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], { get stdout() { onOrigin.asked++; return onOrigin.listed; } }],
    [["git", "fetch", "-q", "--stdin", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin"], {}],
    [["git", "--no-replace-objects", "cat-file", "--batch"], { get stdout() { return onOrigin.commits; } }],
  ] });
  const phases = [
    phaseDoc({ gate: "outward", tasks: [task({ gate: true, text: "Gate: Publish" })] }),
    phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Hidden implementation detail" })] }),
  ];
  joinedFiles(tree, phases);
  seedRecord(checkout.record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT }) });
  const run = (...args: string[]) => planCommand(tree.root, args, joinDeps(checkout));
  return { ...checkout, run, phases, commonDir, onOrigin };
}
