import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { RECORD_REF } from "../record/layout";
import { pushedBranch } from "../sync/cloud-tips";
import { readRemote } from "../sync/fetch";
import { beginRound, storeRound } from "../sync/round";
import { bookkeeping } from "../hub/change";
import { fakeOrigin } from "./fake-origin";
import { valueOf, hubFolder } from "./hub-fixture";
import { stubRunner } from "./stub-runner";

const branch = "cloud/worker", tip = "c".repeat(40), board = "a".repeat(40);
const listing = board + "\t" + RECORD_REF + "\n" + tip + "\trefs/heads/" + branch + "\n";

function clone(text: string) {
  const runner = stubRunner([
    [["git", "symbolic-ref"], { code: 1 }],
    [["git", "for-each-ref"], {}],
    [["git", "ls-remote"], { stdout: text }],
    [["git", "fetch"], { code: 1, stderr: "board timeout" }],
  ]);
  return { cwd: "/test", git: gitAt("/test", runner), network: { run: async (argv: readonly string[]) => runner.run(argv) }, calls: runner.calls };
}

test("a matching shared board requires no local objects, tracking movement or stamp", async () => {
  const here = clone(listing);
  const state = valueOf(await readRemote(here, { folders: [], cloud: [branch] }, { record: board, claims: new Set(), tips: new Map() }));
  expect(state.record).toBe(board);
  expect(state.tracked).not.toBeTrue();
  expect(here.calls.filter(call => ["fetch", "update-ref"].includes(call[1]!))).toBeEmpty();
});

test("a failed board and claim transfer keeps a successful worker listing", async () => {
  using home = hubFolder();
  const hub = home.open();
  const lease = valueOf(bookkeeping.takeLease(hub, "sync", "owner", 10, 45000))!;
  const begun = valueOf(beginRound(hub, "p", lease, 10));
  const here = clone(listing + "b".repeat(40) + "\trefs/spec-claims/a/1\n");
  const state = valueOf(await readRemote(here, { folders: [], cloud: [branch] }, begun.known));
  expect(storeRound(hub, begun, state, fakeOrigin().clone().history)).toContain("board timeout");
  expect(valueOf(pushedBranch(hub, "p", branch))).toEqual({ tip, since: 10, readAt: 10 });
  expect(hub.db.query("SELECT record_at, claims_at FROM synced WHERE project = 'p'").get()).toEqual({ record_at: 0, claims_at: 0 });
});

test("a cold clone cannot replace a board whose previous tip it cannot compare", async () => {
  const here = clone(listing);
  here.git.out = (args: readonly string[]) => ({ ok: true, value: args.includes("--batch-check") ? board + " commit 80" : args.includes(board) ? "commit" : "" });
  const state = valueOf(await readRemote(here, { folders: [], cloud: [] }, { record: "b".repeat(40), claims: new Set(), tips: new Map() }));
  expect(state.record).toBeUndefined();
  expect(state.transferProblem).toBeDefined();
});
