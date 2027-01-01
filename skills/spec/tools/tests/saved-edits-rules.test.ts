import { expect, test } from "bun:test";
import type { BranchPull } from "../pr/seen-pulls";
import { pullOf, whyCommitsStay, type BranchSeen } from "../publish/branch-rules";
import { LATE_MS, mustStay, whatToTell, type Looked, type Told } from "../sessions/saved-edits-rules";

// What a session reads over several turns, one entry each.
function told(...turns: [Looked, now?: number][]): string[][] {
  let known: Told = {};
  return turns.map(([looked, now = 0]) => {
    const { told: next, lines } = whatToTell(known, looked, now);
    known = JSON.parse(JSON.stringify(next));
    return lines;
  });
}
const says = (text: string) => expect.stringContaining(text);
const env = { path: ".env", why: "looks like a secret by its name" }, video = { path: "a.mp4", why: "is over 20 MB" };

test("a session hears once that its edits are copied, and of a file that isn't when it is new", () => {
  const copy = (leftOut: (typeof env)[] = []): [Looked] => [{ copy: { edited: true, leftOut } }];
  expect(told(copy(), copy(), copy([env]), copy([env]), copy([env, video]))).toEqual([[says("are copied to origin")], [], [says(".env (looks like a secret by its name)")], [], [says("a.mp4 (is over 20 MB)")]]);
  expect(told(copy([env]), [{}], copy([env]))[2], "it was gone for a while").toEqual([says(".env")]);
});

test("a copy that fails is told once, and again after one that worked", () => {
  const failed: [Looked] = [{ problem: { reason: "the edits are 120 MB together" } }], worked: [Looked] = [{ copy: { edited: true, leftOut: [env] } }];
  expect(told(worked, failed, failed, worked, failed).map((lines) => lines.length)).toEqual([2, 1, 0, 0, 1]);
  expect(told(failed)[0]).toEqual([says("only on this computer: the edits are 120 MB together")]);
});

test("a remote that doesn't answer is mentioned only when it takes long", () => {
  const silent = (now: number): [Looked, number] => [{ problem: { reason: "timed out", since: 1_000 } }, now];
  expect(told(silent(2_000), silent(LATE_MS + 1_000), silent(LATE_MS * 2)).map((lines) => lines.length)).toEqual([0, 1, 0]);
});

test("why commits don't leave is told once for each reason", () => {
  const because = (reason: string): [Looked] => [{ stays: { reason, ifCopied: "They are safe." } }];
  expect(told(because("in review"), because("in review"), because("merged"), [{}], because("merged")).map((lines) => lines.length)).toEqual([1, 0, 1, 0, 1]);
});

test("a branch moves by itself unless it is main, somebody else's, in review, merged, or has a key in it", () => {
  const seen = (rest: Partial<BranchSeen> = {}) => whyCommitsStay({ branch: "feat/tags", main: "main", isYours: true, ...rest });
  const pull = (state: string, draft = false) => ({ pull: { number: 7, state, draft } });
  expect([seen(), seen(pull("OPEN", true)), seen(pull("CLOSED"))]).toEqual([undefined, undefined, undefined]);
  expect([seen({ branch: undefined }), seen({ branch: "main" }), seen({ isYours: false, ...pull("OPEN") })], "nobody has to hear this").toEqual(["quiet", "quiet", "quiet"]);
  expect([seen(pull("OPEN")), seen(pull("MERGED")), seen({ held: { what: "abcdef0 has .env, which looks like a secret by its name", wayOut: "Take it out" } })]).toMatchObject([{ reason: says("in review") }, { reason: says("is merged") }, { reason: says("abcdef0 has .env, which looks like a secret by its name. So feat/tags isn't pushed by itself. Take it out.") }]);
});

test("the PR that decides about a branch is the open one, else the merged one whose merge it lacks", () => {
  const pr = (number: number, state: BranchPull["state"], rest: Partial<BranchPull> = {}): BranchPull => ({ number, state, draft: false, base: "main", ...(state === "MERGED" && { mergeCommit: `merge${number}` }), ...rest });
  const of = (pulls: BranchPull[], { has = [], main = "main" }: { has?: string[]; main?: string | null } = {}) => pullOf(pulls, main ?? undefined, (merge) => has.includes(merge))?.number;
  expect(of([])).toBeUndefined();
  expect([of([pr(3, "OPEN"), pr(5, "MERGED")]), of([pr(3, "OPEN", { base: "feat/other" }), pr(5, "MERGED")])], "an open one, whatever its base").toEqual([3, 3]);
  expect([of([pr(3, "MERGED"), pr(5, "CLOSED")]), of([pr(3, "MERGED"), pr(5, "CLOSED")], { has: ["merge3"] })], "a newer closed one doesn't hide a merge").toEqual([3, 5]);
  expect(of([pr(3, "CLOSED"), pr(5, "MERGED")], { has: ["merge5"] }), "it has the merge").toBeUndefined();
  expect([of([pr(3, "MERGED"), pr(5, "MERGED")], { has: ["merge3"] }), of([pr(3, "MERGED", { mergeCommit: undefined }), pr(5, "MERGED")], { has: ["merge5"] })], "only the newest merge").toEqual([5, undefined]);
  expect([of([pr(3, "MERGED", { fork: true }), pr(5, "OPEN", { fork: true })]), of([pr(3, "MERGED", { base: "feat/other" })])], "a fork and another base").toEqual([undefined, undefined]);
  expect([of([pr(3, "MERGED", { mergeCommit: undefined, base: undefined })]), of([pr(3, "MERGED")], { main: null })], "what nobody knows keeps it").toEqual([3, 3]);
});

test("a copy stays for every file that is nowhere else, unless its folder goes on and has some of it", () => {
  const stays = (lost: string[], isSameFolder: boolean, isClean: boolean) => mustStay({ files: ["a", "b"], lost }, { isSameFolder, isClean });
  expect([stays([], true, true), stays([], false, false)], "all of it is somewhere").toEqual([false, false]);
  expect([stays(["b"], true, true), stays(["b"], false, false), stays(["b"], false, true)]).toEqual([true, true, true]);
  expect([stays(["b"], true, false), stays(["a", "b"], true, false)], "dropping one is work, losing all is none").toEqual([false, true]);
});
