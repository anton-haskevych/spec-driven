import { describe, expect, test } from "bun:test";
import { prDocPath, specDocPath } from "../plan/kinds";
import { endedBeforeCut, githubPrState, matchPrDoc, prDocAfter, prSyncPlan as syncPlan, readSpecPrDocs, type IsAncestor, type PrObserved, type PrSighting } from "../plan/pr-sync";
import { viewOf } from "./fake-record";
import { prDoc, specDoc } from "./record-factories";

const noAncestry: IsAncestor = () => false;
const prSyncPlan = (sightings: readonly PrSighting[], isAncestor: IsAncestor = noAncestry) => syncPlan(sightings, isAncestor);
const seen = (overrides: Partial<PrObserved> = {}): PrObserved => ({ number: 7, branch: "feat/checkout-pr-a", state: "open", headRefOid: "aaa111", ...overrides });

describe("githubPrState", () => {
  test.each([
    ["MERGED", false, false, "merged"],
    ["CLOSED", true, false, "closed"],
    ["OPEN", true, true, "draft"],
    ["OPEN", false, false, "open"],
    ["OPEN", false, true, "green"],
    ["OPEN", false, undefined, "ready"],
  ] as const)("%s draft=%s green=%s → %s", (state, isDraft, green, expected) => {
    expect(githubPrState(state, isDraft, green)).toBe(expected);
  });
});

describe("prDocAfter", () => {
  test("a not-opened document takes the PR's number, state and head", () => {
    expect(prDocAfter(prDoc(), seen())).toEqual(prDoc({ number: 7, state: "open", headRefOid: "aaa111" }));
  });

  test("nothing differs → undefined", () => {
    expect(prDocAfter(prDoc({ number: 7, state: "open", headRefOid: "aaa111" }), seen())).toBeUndefined();
  });

  test("merge fields are added to the same PR", () => {
    const after = prDocAfter(prDoc({ number: 7, state: "green", headRefOid: "aaa111" }), seen({ state: "merged", mergedAt: "2026-11-12", mergedSha: "fff999", method: "squash" }));
    expect(after).toEqual(prDoc({ number: 7, state: "merged", headRefOid: "aaa111", mergedAt: "2026-11-12", mergedSha: "fff999", method: "squash" }));
  });

  test("a new PR number on the group starts the document over, keeping group and branch", () => {
    const closed = prDoc({ number: 7, state: "merged", headRefOid: "aaa111", mergedAt: "2026-11-01", mergedSha: "fff999", method: "squash" });
    expect(prDocAfter(closed, seen({ number: 9, headRefOid: "bbb222", branch: "renamed" }))).toEqual(prDoc({ number: 9, state: "open", headRefOid: "bbb222" }));
  });
});

describe("a ready sighting (CI not read)", () => {
  const green = prDoc({ number: 7, state: "green", headRefOid: "aaa111" });

  test("keeps a green document green while PR and head are the same", () => {
    expect(prDocAfter(green, seen({ state: "ready" }))).toBeUndefined();
  });

  test("a moved head drops it to open", () => {
    expect(prDocAfter(green, seen({ state: "ready", headRefOid: "bbb222" }))).toEqual(prDoc({ number: 7, state: "open", headRefOid: "bbb222" }));
  });

  test("a draft document becomes open", () => {
    expect(prDocAfter(prDoc({ number: 7, state: "draft", headRefOid: "aaa111" }), seen({ state: "ready" }))?.state).toBe("open");
  });
});

describe("matchPrDoc", () => {
  const docs = [prDoc({ group: "A" }), prDoc({ group: "B", number: 4, state: "open", headRefOid: "ccc333" })];

  test("by branch", () => {
    expect(matchPrDoc(docs, seen())?.group).toBe("A");
  });

  test("by number when the branch was renamed", () => {
    expect(matchPrDoc(docs, seen({ number: 4, branch: "feat/renamed" }))?.group).toBe("B");
  });

  test("another PR at the same commit, and one from a fork with the same branch name, are not the group's", () => {
    expect(matchPrDoc(docs, seen({ branch: "feat/copy", headRefOid: "ccc333" }))).toBeUndefined();
    expect(matchPrDoc(docs, seen({ fork: true }))).toBeUndefined();
  });

  test("neither → undefined", () => {
    expect(matchPrDoc(docs, seen({ branch: "feat/other", headRefOid: "zzz" }))).toBeUndefined();
  });
});

describe("prSyncPlan", () => {
  const view = viewOf({ [specDocPath("checkout")]: specDoc({ layout: 2 }), [prDocPath("checkout", "A")]: prDoc() });

  test("replaces the matched document", () => {
    const planned = prSyncPlan([{ spec: "checkout", seen: seen() }])(view);
    expect(planned).toEqual({ ops: [{ op: "replace", path: prDocPath("checkout", "A"), doc: prDoc({ number: 7, state: "open", headRefOid: "aaa111" }) }], message: "record: PR #7 of checkout is open" });
  });

  test("already up to date → unchanged", () => {
    const current = viewOf({ [specDocPath("checkout")]: specDoc({ layout: 2 }), [prDocPath("checkout", "A")]: prDoc({ number: 7, state: "open", headRefOid: "aaa111" }) });
    expect(prSyncPlan([{ spec: "checkout", seen: seen() }])(current)).toEqual({ unchanged: true });
  });

  test("a PR no group takes is refused with its number and branch", () => {
    expect(prSyncPlan([{ spec: "checkout", seen: seen({ branch: "feat/x", headRefOid: "zzz" }) }])(view)).toEqual({ refused: "PR #7 (feat/x) matches no PR group of checkout" });
  });

  test("a spec not on the board is refused", () => {
    expect(prSyncPlan([{ spec: "billing", seen: seen() }])(view)).toEqual({ refused: "billing is not on the board" });
  });
});

describe("prSyncPlan ends spec-branch mode when the final PR merges", () => {
  const specBranch = { cutFrom: "abc", shipAlone: ["D"] };
  const finalOpen = prDoc({ group: "default", branch: "feat/checkout", number: 20, state: "green", headRefOid: "fff000" });
  const shipAlone = prDoc({ group: "D", number: 5, state: "merged", mergedAt: "2026-11-10", mergedSha: "ddd444", method: "squash" });
  const inMode = (final = finalOpen) =>
    viewOf({
      [specDocPath("checkout")]: specDoc({ layout: 2, specBranch }),
      [prDocPath("checkout", "default")]: final,
      [prDocPath("checkout", "A")]: prDoc({ group: "A" }),
      [prDocPath("checkout", "B")]: prDoc({ group: "B" }),
      [prDocPath("checkout", "D")]: shipAlone,
    });
  const merged = seen({ number: 20, branch: "feat/checkout", headRefOid: "fff000", state: "merged", mergedAt: "2026-11-17", mergedSha: "eee555", method: "squash" });
  const laneMerged = (group: string) => prDoc({ group, number: 20, state: "merged", mergedAt: "2026-11-17", mergedSha: "eee555", method: "squash" });

  test("the same write copies number, state and merge onto every lane document and removes specBranch", () => {
    const planned = prSyncPlan([{ spec: "checkout", seen: merged }])(inMode());
    expect(planned).toEqual({
      ops: [
        { op: "replace", path: prDocPath("checkout", "default"), doc: { ...finalOpen, state: "merged", mergedAt: "2026-11-17", mergedSha: "eee555", method: "squash" } },
        { op: "replace", path: prDocPath("checkout", "A"), doc: laneMerged("A") },
        { op: "replace", path: prDocPath("checkout", "B"), doc: laneMerged("B") },
        { op: "update", path: specDocPath("checkout"), patch: { specBranch: null } },
      ],
      message: "record: PR #20 of checkout is merged · spec-branch mode ended",
    });
  });

  test.each([["before", 0], ["after", 1]])("a lane whose own PR is seen %s the final one changes once", (_, order) => {
    const lane = { spec: "checkout", seen: seen({ number: 12, branch: "feat/checkout-pr-a", state: "merged", mergedAt: "2026-11-16", mergedSha: "aaa111" }) };
    const both = [lane, { spec: "checkout", seen: merged }];
    const planned = prSyncPlan(order ? both.toReversed() : both)(inMode());
    const paths = "ops" in planned ? planned.ops.map((op) => op.path) : [];
    expect(paths.toSorted()).toEqual([prDocPath("checkout", "A"), prDocPath("checkout", "B"), prDocPath("checkout", "default"), specDocPath("checkout")].toSorted());
    expect("ops" in planned && planned.ops.find((op) => op.path === prDocPath("checkout", "A"))).toMatchObject({ doc: { state: "merged" } });
  });

  test("a final document already merged with the mode still on ends it", () => {
    const already = { ...finalOpen, state: "merged" as const, mergedAt: "2026-11-17", mergedSha: "eee555", method: "squash" as const };
    const planned = prSyncPlan([{ spec: "checkout", seen: merged }])(inMode(already));
    expect("ops" in planned && planned.ops.map((op) => op.path)).toEqual([prDocPath("checkout", "A"), prDocPath("checkout", "B"), specDocPath("checkout")]);
  });

  test("a closed final PR keeps the mode", () => {
    const planned = prSyncPlan([{ spec: "checkout", seen: { ...merged, state: "closed" } }])(inMode());
    expect("ops" in planned && planned.ops.map((op) => op.path)).toEqual([prDocPath("checkout", "default")]);
  });

  test("a merge into another branch ships nothing: the mode and every lane stay", () => {
    expect(syncPlan([{ spec: "checkout", seen: { ...merged, base: "staging" } }], noAncestry, undefined, "main")(inMode())).toEqual({ unchanged: true });
    expect(syncPlan([{ spec: "checkout", seen: { ...merged, base: "main" } }], noAncestry, undefined, "main")(inMode())).toHaveProperty("ops");
  });

  test("outside the mode a merged default group changes only its own document", () => {
    const plain = viewOf({ [specDocPath("checkout")]: specDoc({ layout: 2 }), [prDocPath("checkout", "default")]: prDoc({ group: "default", branch: "feat/checkout" }) });
    const planned = prSyncPlan([{ spec: "checkout", seen: merged }])(plain);
    expect("ops" in planned && planned.ops.map((op) => op.path)).toEqual([prDocPath("checkout", "default")]);
  });
});

// CRM 2026-11-28: feat/staff-ios-app-next-builds shipped #1391 and was deleted, crew start --spec cut it again from
// main, and 19 seconds later a board sync saw #1391 on that branch and ended the new run as "merged".
describe("a PR that ended before the spec branch was cut", () => {
  const specBranch = { cutFrom: "a1ff789", cutAt: "2026-11-29T06:38:11Z", shipAlone: [] };
  const shipped = { number: 1391, headRefOid: "ff65085", mergedAt: "2026-11-27", mergedSha: "a3ff7fb", method: "merge" as const };
  const afterCut = () =>
    viewOf({
      [specDocPath("checkout")]: specDoc({ layout: 2, specBranch }),
      [prDocPath("checkout", "default")]: prDoc({ group: "default", branch: "feat/checkout" }),
      [prDocPath("checkout", "I")]: prDoc({ group: "I", state: "merged", ...shipped }),
      [prDocPath("checkout", "J")]: prDoc({ group: "J" }),
      [prDocPath("checkout", "L")]: prDoc({ group: "L" }),
    });
  const old = seen({ number: 1391, branch: "feat/checkout", state: "merged", headRefOid: "ff65085", mergedAt: "2026-11-27", mergedSha: "a3ff7fb", endedAt: "2026-11-27T17:03:53Z" });
  const onMain: IsAncestor = (sha, of) => sha === "a3ff7fb" && of === "a1ff789";

  test("its merge commit under cutFrom: never the final PR, and the mode stays on", () => {
    expect(prSyncPlan([{ spec: "checkout", seen: { ...old, endedAt: undefined } }], onMain)(afterCut())).toEqual({ unchanged: true });
  });

  test("merged or closed before cutAt, ancestry unknown: the same", () => {
    expect(prSyncPlan([{ spec: "checkout", seen: old }])(afterCut())).toEqual({ unchanged: true });
    const closed = seen({ number: 1300, branch: "feat/checkout", state: "closed", headRefOid: "0de0de0", endedAt: "2026-11-20T10:00:00Z" });
    expect(prSyncPlan([{ spec: "checkout", seen: closed }])(afterCut())).toEqual({ unchanged: true });
  });

  test("a stale sighting doesn't refuse the PRs synced with it", () => {
    const lane = seen({ number: 1420, branch: "feat/checkout-pr-j", headRefOid: "j000001" });
    const planned = prSyncPlan([{ spec: "checkout", seen: old }, { spec: "checkout", seen: lane }], onMain)(afterCut());
    expect("ops" in planned && planned.ops.map((op) => op.path)).toEqual([prDocPath("checkout", "J")]);
  });

  test("the final PR merged after the cut still ends the mode", () => {
    const final = seen({ number: 1450, branch: "feat/checkout", state: "merged", headRefOid: "f1a1f1a", mergedSha: "e901794", endedAt: "2026-11-30T09:00:00Z" });
    const planned = prSyncPlan([{ spec: "checkout", seen: final }], onMain)(afterCut());
    expect("message" in planned && planned.message).toBe("record: PR #1450 of checkout is merged · spec-branch mode ended");
  });

  test("endedBeforeCut: open PRs, specs outside the mode, and a merge not under cutFrom never are", () => {
    expect(endedBeforeCut(specBranch, { ...old, state: "open" }, onMain)).toBe(false);
    expect(endedBeforeCut(undefined, old, onMain)).toBe(false);
    expect(endedBeforeCut({ cutFrom: "a1ff789", shipAlone: [] }, { ...old, mergedSha: "other" }, onMain)).toBe(false);
  });
});

test("readSpecPrDocs reads one spec's PR documents and skips one that doesn't read", () => {
  const view = viewOf({
    [prDocPath("checkout", "A")]: prDoc(),
    [prDocPath("checkout", "B")]: { group: "B" },
    [prDocPath("billing", "A")]: prDoc({ branch: "feat/billing-pr-a" }),
  });
  expect(readSpecPrDocs(view, "checkout")).toEqual([prDoc()]);
});
