import { describe, expect, test } from "bun:test";
import type { BranchPush } from "../plan/docs/branch-push";
import type { ReleaseContents } from "../crew/rules/release-contents";
import { parseRelease } from "../commands/crew/release";
import { releaseStepLines } from "../crew/release-step-lines";
import { releaseStep, type PrSeen, type ReleaseSituation } from "../crew/rules/release-step";
import { releaseRequest, sealedRelease } from "./record-factories";

const HEAD = "4ead";
const eligible: ReleaseContents = { kind: "eligible", phases: sealedRelease().phases, leftOut: ["3"] };
const blocked = (...by: Extract<ReleaseContents, { kind: "blocked" }>["by"]): ReleaseContents => ({ kind: "blocked", ready: ["1"], by });
const by = (phase: string, why: "writer" | "unfinished" | "unmerged" | "question") => ({ phase, why, reason: `${why} ${phase}` });
const fix = (from: string, to: string): BranchPush => ({ from, to, by: "sitter" });
const open = (overrides: Partial<Extract<PrSeen, { kind: "read" }>> = {}): PrSeen => ({ kind: "read", number: 42, state: "open", head: HEAD, held: false, ...overrides });

const asked = (overrides: Partial<ReleaseSituation> = {}): ReleaseSituation =>
  ({ release: releaseRequest(), pr: { kind: "none" }, tip: HEAD, contents: eligible, pushes: [], attributed: [], unsent: false, sitter: false, stuck: new Map(), ...overrides });
const sealed = (overrides: Partial<ReleaseSituation> = {}) => asked({ release: releaseRequest({ sealed: sealedRelease() }), ...overrides });
const numbered = (overrides: Partial<ReleaseSituation> = {}) => asked({ release: releaseRequest({ sealed: sealedRelease(), pr: 42 }), ...overrides });
const kind = (situation: ReleaseSituation) => releaseStep(situation).kind;

describe("before the seal", () => {
  test("a running worker is waited for by name, and its handoff leads to the seal", () => {
    expect(releaseStep(asked({ contents: blocked(by("3", "writer")) }))).toEqual({ kind: "wait", for: expect.stringContaining("3") });
    expect(kind(asked())).toBe("seal");
  });

  test("only work the branch still needs may go on", () => {
    const needed = blocked(by("2", "writer"), by("3", "unfinished"), by("4", "unmerged"));
    expect(releaseStep(asked({ contents: needed }))).toEqual({ kind: "finish", phases: ["3", "4"] });
    expect(kind(asked({ release: releaseRequest({ finish: ["4", "3"] }), contents: needed }))).toBe("wait");
  });

  test("a question is asked, never worked on", () => {
    expect(releaseStep(asked({ contents: blocked(by("3", "question")) }))).toMatchObject({ kind: "ask", about: expect.stringContaining("question 3") });
  });

  test("work that can't start says what it waits for", () => {
    const stuck = asked({ release: releaseRequest({ finish: ["3"] }), contents: blocked(by("3", "unfinished")), stuck: new Map([["3", "phase 2a"]]) });
    expect(releaseStep(stuck)).toMatchObject({ kind: "ask", about: expect.stringContaining("phase 2a") });
  });

  test("nothing new ends the request, and an unexplained change is the overseer's to explain", () => {
    expect(kind(asked({ contents: { kind: "nothing-new" } }))).toBe("end");
    expect(releaseStep(asked({ contents: { kind: "reconcile", reason: "commit abc", lane: "B" } }))).toMatchObject({ kind: "ask", about: expect.stringContaining("commit abc") });
  });

  test.each([
    ["merge 91125b3900c0 threw away what a commit changed in a.sql", { attribute: { commits: "91125b3900c0", by: "4" } }],
    ["commit 91125b3 changes a.sql: nobody recorded who brought it in", { attribute: { commits: "91125b3", by: "4" } }],
    ["the lanes can't be read", { stop: true }],
  ])("the command that settles \"%s\" runs as printed", (reason, asks) => {
    const situation = asked({ contents: { kind: "reconcile", reason } });
    const [line = ""] = releaseStepLines("alpha", releaseStep(situation), situation).forYou;
    const printed = /crew release (--spec alpha (?:--stop|--attribute (?:<[^>]+>|\w+) --by <[^>]+>))/.exec(line)?.[1] ?? "";
    const filled = printed.replace("<commit | from..to>", "91125b3").replace(/<[^>]+>/, "4");
    expect(parseRelease(filled.split(" "))).toMatchObject({ spec: "alpha", ...asks });
  });

  test("a PR this request didn't open is never taken over", () => {
    expect(releaseStep(asked({ pr: open() }))).toMatchObject({ kind: "ask", about: expect.stringContaining("#42") });
  });
});

describe("sealed, no PR yet", () => {
  test("the PR's worker is wanted once, and left alone while it works", () => {
    expect(kind(sealed())).toBe("launch");
    expect(kind(sealed({ sitter: true, tip: "other", contents: blocked(by("3", "writer")) }))).toBe("wait");
  });

  test("a late claim, other contents or a foreign head drop the seal", () => {
    expect(kind(sealed({ contents: blocked(by("3", "writer")) }))).toBe("unseal");
    expect(kind(sealed({ contents: { ...eligible, phases: [] } }))).toBe("unseal");
    expect(kind(sealed({ tip: "foreign" }))).toBe("unseal");
  });

  test("the worker's own fixes keep the seal, whatever order they were saved in", () => {
    expect(kind(sealed({ tip: "fix2", pushes: [fix("fix1", "fix2"), fix(HEAD, "fix1")] }))).toBe("launch");
    expect(kind(sealed({ tip: "fix2", pushes: [fix(HEAD, "never-landed"), fix(HEAD, "fix2")] }))).toBe("launch");
    expect(kind(sealed({ tip: "fix2", pushes: [{ from: HEAD, to: "fix2", by: { lane: "A" } }] }))).toBe("unseal");
    expect(kind(sealed({ tip: "fix2", attributed: [{ commit: "fix2", by: "sitter" }] }))).toBe("launch");
    expect(kind(sealed({ tip: "fix2", unsent: true }))).toBe("wait");
  });

  test("silence from GitHub decides nothing", () => {
    expect(kind(sealed({ pr: { kind: "unknown", reason: "timeout" }, tip: "foreign" }))).toBe("wait");
  });

  test("a PR whose create reply was lost is found and saved", () => {
    expect(releaseStep(sealed({ pr: open() }))).toEqual({ kind: "save-number", number: 42 });
  });
});

describe("with a PR", () => {
  test("its worker or the reviewer has the turn", () => {
    expect(kind(numbered({ pr: open(), sitter: true }))).toBe("wait");
    expect(kind(numbered({ pr: open({ held: true }) }))).toBe("wait");
  });

  test("an open PR nobody works on gets its worker back, also for a review", () => {
    expect(kind(numbered({ pr: open() }))).toBe("launch");
    expect(releaseStep(numbered({ pr: open({ held: true, review: { kind: "changes", id: 7, launched: false } }) }))).toMatchObject({ kind: "launch", review: 7 });
    expect(releaseStep(numbered({ pr: open({ held: true, review: { kind: "approved" } }) }))).toMatchObject({ kind: "launch", approved: true });
  });

  test("foreign commits stop for the overseer, but not before the worker's own save could land", () => {
    expect(releaseStep(numbered({ pr: open({ head: "foreign" }) }))).toMatchObject({ kind: "ask", about: expect.stringContaining("foreign") });
    expect(kind(numbered({ pr: open({ head: "foreign" }), unsent: true }))).toBe("wait");
    expect(kind(numbered({ pr: open({ head: "foreign" }), sitter: true }))).toBe("wait");
  });

  test("a merge that holds the sealed work goes on, whatever else it holds", () => {
    const merged = (holdsSeal: boolean | "unknown") => numbered({ pr: open({ state: "merged", head: "updated", holdsSeal }), tip: "foreign", sitter: true });
    expect(kind(merged(true))).toBe("continue");
    expect(releaseStep(merged(false))).toMatchObject({ kind: "ask", uncounted: true });
    expect(kind(merged("unknown"))).toBe("wait");
  });

  test("a closed PR stops the work until someone decides", () => {
    expect(kind(numbered({ pr: open({ state: "closed" }) }))).toBe("closed");
  });
});
