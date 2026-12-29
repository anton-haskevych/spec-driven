import { encodeRemotePayload } from "../claims/remote-payload";
import { STUB_ORIGIN } from "./stub-runner";
import type { ReadClaim } from "../claims/claim-store";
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
  const listed = () => [...claims.refs].map(([path, { sha }]) => sha + "\trefs/spec-claims/" + path + "\n").join("");
  const bodies = () => [...claims.refs.values()].map(({ sha, claim, holder }) => {
    const body = "tree 1\n\n" + encodeRemotePayload(claim, holder);
    return sha + " commit " + Buffer.byteLength(body) + "\n" + body + "\n";
  }).join("");
  const onOrigin = { listed: "", commits: "", asked: 0 };
  const origin = { url: STUB_ORIGIN };
  const checkout = fakeCheckout({ commonDir, answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain"], { stdout: "worktree " + tree.root + "\nHEAD " + "a".repeat(40) + "\nbranch refs/heads/feat/x\n\n" }],
    [["git", "remote", "get-url", "--all", "origin"], { get stdout() { return origin.url; } }],
    [["git", "remote", "get-url", "--push", "--all", "origin"], { get stdout() { return origin.url; } }],
    [["git", "config", "--get-all", "remote.origin.url"], { get stdout() { return origin.url; } }],
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { code: 1 }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], { get stdout() { onOrigin.asked++; return onOrigin.listed || listed(); } }],
    [["git", "fetch", "-q", "--stdin", "--refmap=", "--no-write-fetch-head", "--no-prune", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin"], {}],
    [["git", "--no-replace-objects", "cat-file", "--batch"], { get stdout() { return onOrigin.commits || bodies(); } }],
  ] });
  joinedFiles(tree, phases);
  seedRecord(checkout.record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, ...spec }) });
  const race = simulatePublication(checkout, claims);
  const run = (...args: string[]) => planCommand(tree.root, args, joinDeps(checkout));
  return { ...checkout, origin, claims, race, run, phases, commonDir, onOrigin };
}

function simulatePublication(checkout: ReturnType<typeof fakeCheckout>, claims: ReturnType<typeof fakeRemote>) {
  const race = { interrupt: false, beforePush: () => {} };
  const commits = new Map<string, ReadClaim>();
  const { runner, record } = checkout;
  const runGit = runner.run;
  runner.run = (argv, options) => {
    const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
    if (argv[1] === "mktree") return ok("tree");
    if (argv[1] === "commit-tree") {
      const { holder, ...claim } = JSON.parse(argv.at(-1)!);
      const result = claims.prepare({ claim, holder });
      if (!result.ok) throw Error(result.reason);
      commits.set(result.value.sha, result.value);
      return ok(result.value.sha);
    }
    if (argv[1] !== "push") return runGit(argv, options);
    const updates = argv.slice(argv.indexOf("origin") + 1).map(pair => {
      const [sha, ref] = pair.split(":");
      const expected = argv.find(arg => arg.startsWith("--force-with-lease=" + ref + ":"))?.split(":")[1];
      return { sha: sha!, ref: ref!, expected, pair };
    });
    const board = updates.find(u => u.ref === RECORD_REF);
    if (board) race.beforePush();
    const guards = updates.filter(u => u.ref.startsWith("refs/spec-claims/"));
    const conflict = guards.find(u => (claims.refs.get(u.ref.slice("refs/spec-claims/".length))?.sha ?? "") !== u.expected);
    const reject = (stale: string) => ({ code: 1, stderr: "", stdout: "To origin\n" +
      updates.map(u => "!\t" + u.pair + "\t[rejected] (" + (u.ref === stale ? "stale info" : "atomic push failed") + ")").join("\n") + "\nDone\n" });
    if (conflict) return reject(conflict.ref);
    const noAnswer = { code: 1, stdout: "", stderr: "no answer" };
    let lost = false;
    if (board) {
      const answer = record.push(board.sha, { kind: "at", sha: board.expected! });
      if (answer.kind === "refused") return reject(RECORD_REF);
      lost = answer.kind !== "pushed";
      if (lost && record.tip !== board.sha) return noAnswer;
    }
    for (const { sha, ref } of guards) {
      const path = ref.slice("refs/spec-claims/".length);
      if (sha) claims.refs.set(path, commits.get(sha)!);
      else if (!race.interrupt) claims.refs.delete(path);
    }
    if (lost) return noAnswer;
    return ok(updates.map(({ pair }) => " \t" + pair + "\tupdated").join("\n"));
  };
  return race;
}
