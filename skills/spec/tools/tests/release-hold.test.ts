import { releaseAsAsked } from "../commands/crew/release";
import { readReleaseSituation } from "../crew/read-release-situation";
import { crewDepsOn } from "./crew-fake-deps";
import { describe, expect, test } from "bun:test";
import { mayPush, mayStart, type ReleaseReading, type Start } from "../crew/rules/release-hold";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { prDocPath, specDocPath } from "../plan/kinds";
import { holdOn, pushGateOn } from "../plan/push-hold";
import { readRelease, startOf } from "../plan/release-request";
import { pushBranch, SAVE, type PushHold } from "../publish/push";
import { send } from "../publish/save-send";
import type { Save } from "../publish/save-attempt";
import { gitAt } from "../core/git";
import { checkout } from "../publish/revision-checkout";
import { stage } from "../publish/revision";
import { fakeCheckout } from "./command-deps";
import { seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, releaseRequest, sealedRelease, specDoc } from "./record-factories";
import { publishedBranch, STUB_ORIGIN, stubRunner } from "./stub-runner";

const asked = releaseRequest({ finish: ["4"] });
const sealed = releaseRequest({ finish: ["4"], pr: 42, sealed: sealedRelease() });

describe("who may start", () => {
  const releases: Record<string, ReleaseReading> = { none: undefined, asked, sealed, unread: "unread" };
  const other = { phase: "3", integrating: true, claim: "new", who: "other" } as const;
  const rows: [string, Start, string[]][] = [
    ["a new claim", other, ["none"]],
    ["a new claim the release needs finished", { ...other, phase: "4" }, ["none", "asked"]],
    ["a claim this session already has", { ...other, claim: "own" }, ["none", "asked"]],
    ["a take-over", { ...other, claim: "take-over" }, ["none", "asked"]],
    ["the PR's own worker", { ...other, who: "sitter" }, ["none", "asked", "sealed", "unread"]],
    ["a phase that ships alone", { ...other, integrating: false }, ["none", "asked", "sealed", "unread"]],
  ];
  test.each(rows)("%s", (_, start, free) => {
    expect(Object.keys(releases).filter((name) => mayStart(releases[name], start) === "yes")).toEqual(free);
  });

  test("a refusal names the PR, its phases and who asked; an unread one says so", () => {
    const held = mayStart(sealed, other);
    for (const part of ["#42", "phase 1", "Anton"]) expect(held).toMatchObject({ reason: expect.stringContaining(part) });
    expect(held).not.toHaveProperty("unread");
    expect(mayStart("unread", other)).toMatchObject({ unread: true });
  });

  test("what ships alone is known from the branch, and from the seal once the merge took the branch away", () => {
    const phases = [phaseDoc({ id: "1", pr: "A" }), phaseDoc({ id: "2", pr: "F" }), phaseDoc({ id: "3", code: false })];
    const free = (spec: Parameters<typeof specDoc>[0]) => ["1", "2", "3", "pr-A", "pr-f", "gone"].filter((id) => !startOf({ spec: specDoc(spec), phases }, id).integrating);
    expect(free({ specBranch: { cutFrom: "c0", shipAlone: ["F"] } })).toEqual(["2", "3", "pr-f"]);
    expect(free({ release: releaseRequest({ sealed: sealedRelease({ shipAlone: ["F"] }) }) })).toEqual(["2", "3", "pr-f"]);
    expect(startOf(undefined, "pr-default").who).toBe("sitter");
  });
});

describe("who may push", () => {
  test.each([
    ["none", undefined, "feat/checkout", "yes"], ["asked", asked, "feat/checkout", "yes"], ["sealed", sealed, "feat/checkout", "no"],
    ["sealed, a lane", sealed, "feat/checkout-pr-a", "yes"], ["unread", "unread", "feat/checkout", "no"],
  ] as const)("%s", (_, release, branch, others) => {
    expect(mayPush(release, { branch, who: "other" }) === "yes" ? "yes" : "no").toBe(others);
    expect(mayPush(release, { branch, who: "sitter" })).toBe("yes");
  });

  const CUT = "0123456789ab".padEnd(40, "0");
  const next = `crew/checkout-${CUT.slice(0, 12)}`;
  const filed = prDoc({ group: "pr42", number: 42, state: "merged", branch: "feat/checkout" });
  const board = (spec: Partial<ReturnType<typeof specDoc>>) => pushGateOn(viewOf({ ...joinedDocs("checkout", [phaseDoc({ pr: "A" })], spec), [prDocPath("checkout", "pr42")]: filed }));

  test("a branch that shipped and was followed by another stays closed without a release", () => {
    const gate = board({ specBranch: { cutFrom: CUT, isolated: true, shipAlone: [] } });
    expect(gate("feat/checkout")).toMatchObject({ movedTo: next });
    expect([next, "feat/checkout-pr-a", "feat/other", "main"].map(gate)).toEqual([undefined, undefined, undefined, undefined]);
  });

  test("the same name cut again is the current branch", () => {
    expect(board({ specBranch: { cutFrom: CUT, shipAlone: [] } })("feat/checkout")).toBeUndefined();
  });

  test("attribution refuses a commit outside the exact advertised head even if tracking moves", async () => {
    const head = "c".repeat(40), stray = "d".repeat(40);
    const { runner, seams, record } = fakeCheckout({ commonDir: "/fake/.git", answers: [
      ...publishedBranch("feat/checkout", head),
      [["git", "rev-parse", "--verify", "-q", stray + "^{commit}"], { stdout: stray }],
      [["git", "--no-replace-objects", "merge-base", "--is-ancestor", stray, head], { code: 1 }],
    ] });
    const before = seedRecord(record, joinedDocs("checkout", [phaseDoc()], { specBranch: { cutFrom: CUT, shipAlone: [] } }));
    record.observed = { tip: before };
    const result = await releaseAsAsked({ root: "/fake", spec: "checkout", deps: crewDepsOn(runner, { seams }),
      crew: () => { throw Error("unexpected release"); } }, { stop: false, attribute: { commits: stray, by: "pr" } });
    expect(result).toContain(stray + " is not on feat/checkout");
    expect(record.tip).toBe(before);
  });

  test("a scheduling pass uses the supplied release observation once, even without a PR", async () => {
    const { runner, seams, record } = fakeCheckout({ commonDir: "/fake/.git", answers: [
      [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}],
    ] });
    record.observed = { tip: seedRecord(record, joinedDocs("checkout", [phaseDoc()], { release: asked })) };
    const result = await readReleaseSituation(import.meta.dir, "checkout", crewDepsOn(runner, { seams }), { sentFor: () => false, stuck: new Map() });
    expect(result).toMatchObject({ ok: true, value: { situation: { release: asked, pr: { kind: "none" } } } });
    expect(record.fetches).toBe(1);
  });

  test("a cold checkout cannot drop a known seal on a failed read", () => {
    const checkout = fakeCheckout({ commonDir: "/fake/.git" });
    const { record, runner } = checkout;
    record.observed = { tip: seedRecord(record, joinedDocs("checkout", [phaseDoc()], { release: sealed })) };
    record.offline = true;
    const read = readRelease("/fake", gitAt("/fake", runner), checkout, "checkout");
    expect(holdOn(read, "feat/checkout", () => "other")).toMatchObject({ unread: true });
    expect(holdOn(read, "feat/other", () => "other")).toBeUndefined();
    expect(record.tracking).toBeUndefined();
  });

  test("after the merge took the branch off the spec, the release still closes it", () => {
    expect(board({ release: sealed })("feat/checkout")).toMatchObject({ reason: expect.stringContaining("#42") });
  });
});

describe("a closed branch gets no push", () => {
  const HEAD = "a".repeat(40);
  const git = () => stubRunner([
    [["git", "symbolic-ref"], { stdout: "feat/checkout" }], [["git", "branch"], { stdout: "feat/checkout" }],
    [["git", "remote", "get-url"], { stdout: STUB_ORIGIN }],
    [["git", "config", "--get-all", "remote.origin.url"], { stdout: STUB_ORIGIN }],
    [["git", "rev-list", "--count"], { stdout: "1" }],
    [["git", "remote"], { stdout: "origin" }], [["git", "rev-parse"], { stdout: HEAD }], [["git"], {}],
  ]);
  const held: PushHold = { reason: "PR #42 is open" };

  test("from the current branch; without an answer it counts as offline", () => {
    const runner = git();
    const push = (gate: PushHold) => pushBranch(gitAt("/w", runner), { defaultBranch: "main" }, { ...SAVE, gate: () => gate });
    expect(push(held)).toEqual({ kind: "refused", ...held, hold: held });
    expect(push({ ...held, unread: true })).toMatchObject({ kind: "offline", ...held });
    expect(runner.calls.filter(([, verb]) => verb === "push")).toEqual([]);
  });

  test("from each step of a save, before anything is recorded as pending", () => {
    for (const step of ["branch", "final", "catch-up"] as const) {
      const runner = git();
      const save: Save = { git: gitAt("/w", runner), scope: { top: "/w", common: "/w/.git", main: "main", branch: "feat/checkout", spec: "checkout", command: "push", origin: "o", key: "k" },
        state: { source: HEAD, warnings: [] }, gate: () => held, check() {}, record() { throw Error("recorded"); }, finish() {}, close() {}, isForeign: false, restart() {} };
      expect(() => send(save, { step, branch: "feat/checkout", expected: "", commit: HEAD, paths: [] }, HEAD), step).toThrow("PR #42");
      expect(save.state.pending).toBeUndefined();
      expect(runner.calls.filter(([, verb]) => verb === "push")).toEqual([]);
    }
  });

  test("from a plan revision with files", () => {
    const runner = git(), repo = gitAt("/w", runner), base = checkout(repo);
    expect(() => stage(repo, base, [{ path: "docs/specs/checkout/x.md", text: "x" }], "k", () => held)).toThrow("PR #42");
    expect(runner.calls.some(([, verb]) => verb === "push" || verb === "commit-tree")).toBeFalse();
  });
});

test("a release that doesn't read makes the document unreadable instead of disappearing", () => {
  const read = (release: unknown) => readSpecDoc({ ...specDoc(), release });
  expect(read(sealed).doc?.release).toEqual(sealed);
  expect(read({ ...sealed, sealed: { branch: "feat/checkout" } }).doc).toBeUndefined();
  expect(viewOf({ [specDocPath("checkout")]: specDoc({ release: asked }) }).doc(specDocPath("checkout"))).toMatchObject({ release: asked });
});
