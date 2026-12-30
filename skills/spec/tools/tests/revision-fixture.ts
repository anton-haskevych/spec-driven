import { STUB_ORIGIN } from "./stub-runner";
import { fakeRemote } from "./fake-remote";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { fakeCheckout, joinDeps } from "./command-deps";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles, withSettings, type Tree } from "./tree";

export function revisionFixture(tree: Tree, phases = [
  phaseDoc({ gate: "outward", tasks: [task({ gate: true, text: "Gate: Publish" })] }),
  phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Hidden implementation detail" })] }),
], spec: Partial<SpecDoc> = {}) {
  withSettings(tree);
  tree.write(".git/HEAD", "");
  const commonDir = join(realpathSync(tree.root), ".git");
  const claims = fakeRemote();
  // How often origin was asked for claims.
  const onOrigin = { asked: 0 };
  const origin = { url: STUB_ORIGIN };
  const checkout = fakeCheckout({ commonDir, answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: "worktree " + tree.root + "\nHEAD " + "a".repeat(40) + "\nbranch refs/heads/feat/x\n\n" }],
    [["git", "remote", "get-url", "--all", "origin"], { get stdout() { return origin.url; } }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { get stdout() { return origin.url; } }],
    [["git", "config", "--get-all", "remote.origin.url"], { get stdout() { return origin.url; } }],
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], { get stdout() { onOrigin.asked++; return ""; } }],
  ] });
  joinedFiles(tree, phases);
  seedRecord(checkout.record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, ...spec }) });
  pushesWithDocuments(checkout);
  const run = (...args: string[]) => planCommand(tree.root, args, joinDeps(checkout));
  return { ...checkout, origin, claims, run, phases, commonDir, onOrigin };
}

// A revision with documents pushes its branch and the board together.
function pushesWithDocuments({ runner, record }: ReturnType<typeof fakeCheckout>) {
  const runGit = runner.run;
  runner.run = (argv, options) => {
    const board = argv[1] === "push" ? argv.find(arg => arg.endsWith(":" + RECORD_REF)) : undefined;
    if (!board) return runGit(argv, options);
    const pairs = argv.slice(argv.indexOf("origin") + 1), [sha] = board.split(":");
    const expected = argv.find(arg => arg.startsWith("--force-with-lease=" + RECORD_REF + ":"))!.split(":").at(-1)!;
    const answer = record.push(sha!, { kind: "at", sha: expected });
    if (answer.kind === "pushed") return { code: 0, stderr: "", stdout: pairs.map(pair => " \t" + pair + "\tupdated").join("\n") };
    if (answer.kind !== "refused") return { code: 1, stdout: "", stderr: "no answer" };
    return { code: 1, stderr: "", stdout: "To origin\n" + pairs.map(pair => "!\t" + pair + "\t[rejected] (" + (pair === board ? "stale info" : "atomic push failed") + ")").join("\n") + "\nDone\n" };
  };
}
