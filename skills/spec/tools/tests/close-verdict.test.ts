import { describe, expect, test } from "bun:test";
import type { CloseFacts, PrFact, RemoteFacts } from "../close/facts";
import { keepsWork, settledBy, type PointCode } from "../close/open-point";
import { alsoHere } from "../close/also-here";
import { closeLine, closeSentence, folderGoes, openLines } from "../close/sentence";
import { closeVerdict, type CloseVerdict } from "../close/verdict";
import { failed, ok, onBranch, OPEN_PR, worked } from "./close-facts";

const remote = (there: Partial<RemoteFacts>) => onBranch({}, there);
const onMain = (here: Partial<CloseFacts> = {}, there: Partial<RemoteFacts> = {}): CloseFacts =>
  onBranch({ branch: "main", place: "main", ...here }, { pr: undefined, pendingDocs: undefined, ...there });
const merged = (extra: Partial<Extract<PrFact, { kind: "found" }>> = {}): PrFact => ({ ...OPEN_PR, state: "merged", ...extra } as PrFact);

const codes = (facts: CloseFacts) => closeVerdict(facts).open.map(({ code }) => code);
const where = (facts: CloseFacts) => {
  const verdict = closeVerdict(facts);
  return verdict.kind === "safe" && verdict.open.length === 0 ? verdict.where : verdict;
};

describe("closeVerdict: nothing open", () => {
  test("the main checkout with nothing left is main", () => {
    expect(where(onMain())).toEqual({ kind: "main" });
  });

  test("a safe close names the follow-up work without keeping the session", () => {
    const facts = onMain({}, { statusDue: "done", followUps: ["ask 2 — Tell Jane", "check 3 — Count exports"] });
    const verdict = closeVerdict(facts);
    expect(verdict.kind).toBe("safe");
    expect(closeLine(verdict)).toContain("Left: ask 2 — Tell Jane, check 3 — Count exports");
  });

  test("a branch with an open PR is that PR", () => {
    expect(where(onBranch())).toEqual({ kind: "pr", branch: "feat/x-pr-a", pr: 12 });
  });

  test("a branch mid-group with no PR is unopened, naming the open phases", () => {
    expect(where(remote({ pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: ["4", "5"] } } }))).toEqual({ kind: "unopened", branch: "feat/x-pr-a", opensAfter: ["4", "5"] });
  });

  test("a merged PR with nothing after it is main, even with the branch's commits on no remote", () => {
    expect(where(remote({ pr: merged() }))).toEqual({ kind: "main" });
  });

  test("a lane merged back reads its spec branch's PR", () => {
    const facts = onBranch({ branch: "feat/x-pr-b", place: "lane" }, { lane: ok({ specBranch: "feat/x", mergedBack: true, isMergedUp: true }), pr: { kind: "none", branch: "feat/x", group: { openPhases: ["6"] } } });
    expect(where(facts)).toEqual({ kind: "unopened", branch: "feat/x", opensAfter: ["6"] });
  });

  test("other specs' documents, code in the main checkout and a change that waits for the board keep nobody", () => {
    expect(codes(onBranch({ uncommitted: ok(["docs/specs/goal-paths/design.md", "docs/specs/_ledger/gotcha-x.md"]) }))).toEqual([]);
    expect(codes(onMain({ uncommitted: ok(["src/app.ts"]) }))).toEqual([]);
    expect(codes(onMain({}, { board: ok({ n: 2, state: "waits" }) }))).toEqual([]);
  });

  test("a journal is named and keeps nobody, uncommitted or in a commit on the default branch", () => {
    const here = onBranch({ uncommitted: ok(["docs/journals/", "web/docs/journals/a.md"]) }), waits = onMain({}, { unpushed: ok({ commits: 0, code: [], journals: ["docs/journals/b.md"] }) });
    expect([here, waits].map(codes)).toEqual([[], []]);
    expect(alsoHere(here).join()).toContain("docs/journals/, web/docs/journals/a.md stays on this computer");
    expect(alsoHere(waits).join()).toContain("docs/journals/b.md stays on this computer");
  });

  test("a finished phase, a PR and a phase that was given back need no note", () => {
    const none = { hasNote: false };
    expect(codes(remote({ worked: ok([worked({ ...none, isDone: true }), worked({ ...none, id: "pr-A", isPr: true }), worked({ ...none, id: "3", isHeld: false })]) }))).toEqual([]);
  });
});

const read = failed("git failed");
// The point, whether it keeps the work here, who settles it, and facts that have it alone.
const ALONE: [PointCode, boolean, string, CloseFacts][] = [
  ["unreadable", true, "agent", onBranch({ uncommitted: read })],
  ["unreadable", true, "agent", onBranch({ unfinishedSave: read })],
  ["dirty-docs", true, "agent", onBranch({ uncommitted: ok(["docs/specs/x/design.md"]) })],
  ["dirty-docs", true, "agent", onBranch({ uncommitted: ok(["docs/specs/x/research/phase-2/"]) })],
  ["dirty-docs", true, "agent", onBranch({ uncommitted: ok(["docs/"]) })],
  ["dirty-code", true, "agent", onBranch({ uncommitted: ok(["src/x.ts"]) })],
  ["unfinished-save", true, "finish", onBranch({ unfinishedSave: ok(true) })],
  ["offline", true, "later", onBranch({ remote: { kind: "offline", reason: "could not resolve host" } })],
  ["unreadable", true, "agent", onBranch({ remote: { kind: "unreadable", reason: "only a cached board plan" } })],
  ["unreadable", true, "agent", remote({ worked: read })],
  ["no-note", true, "agent", remote({ worked: ok([worked({ hasNote: false })]) })],
  ["doctor", true, "agent", remote({ doctor: ["ledger/INDEX.md: no row for a.md"] })],
  ["status", true, "finish", remote({ statusDue: "active" })],
  ["unreadable", true, "agent", remote({ unpushed: read })],
  ["code-on-main", true, "person", onMain({}, { unpushed: ok({ commits: 1, code: ["src/app.ts"] }) })],
  ["unpushed", true, "finish", onMain({}, { unpushed: ok({ commits: 2, code: [] }) })],
  ["unpushed", true, "finish", remote({ unpushed: ok({ commits: 1, code: [] }) })],
  ["holds-key", true, "agent", remote({ unpushed: ok({ commits: 2, code: [], held: "abc1234 has deploy.txt, which holds what looks like an AWS key" }) })],
  ["unreadable", true, "agent", remote({ pendingDocs: read })],
  ["pending-docs", true, "finish", remote({ pendingDocs: ok(["docs/specs/x/design.md"]) })],
  ["unreadable", true, "agent", remote({ board: read })],
  ["unreadable", true, "agent", onBranch({ place: "lane" }, { lane: read })],
  ["not-merged-back", true, "finish", onBranch({ place: "lane" }, { lane: ok({ specBranch: "feat/x", mergedBack: false, isMergedUp: true }) })],
  ["not-merged-up", true, "agent", onBranch({ place: "lane" }, { lane: ok({ specBranch: "feat/x", mergedBack: false, isMergedUp: false }) })],
  ["unreadable", true, "agent", remote({ pr: { kind: "failed", reason: "gh: not logged in" } })],
  ["unreadable", true, "agent", remote({ pr: merged({ codeAfterMerge: read }) })],
  ["pr-closed", false, "person", remote({ pr: merged({ state: "closed" }) })],
  ["pr-base", false, "person", remote({ pr: merged({ state: "open", base: "feat/other" }) })],
  ["code-after-merge", false, "person", remote({ pr: merged({ codeAfterMerge: ok(true) }) })],
  ["pr-not-opened", false, "person", remote({ pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: [] } } })],
  ["no-pr-group", false, "person", remote({ pr: { kind: "none", branch: "feat/x-pr-a" } })],
];

describe("closeVerdict: open points", () => {
  for (const [index, [code, keeps, by, facts]] of ALONE.entries()) test(`case ${index}: ${code} is found alone`, () => {
    const { kind, open } = closeVerdict(facts);
    expect({ kind, open: open.map((point) => `${point.code} ${keepsWork(point)} ${settledBy(point)}`) }).toEqual({ kind: keeps ? "blocked" : "safe", open: [`${code} ${keeps} ${by}`] });
  });

  test("every open point is named at once, in the order they are settled", () => {
    expect(codes(onBranch({ uncommitted: ok(["src/x.ts", "docs/specs/x/design.md"]) }, { worked: ok([worked({ hasNote: false })]), doctor: ["x"], unpushed: ok({ commits: 1, code: [] }) })))
      .toEqual(["dirty-docs", "dirty-code", "no-note", "doctor", "unpushed"]);
  });

  test("while origin is away only what this folder shows is listed beside it", () => {
    expect(codes(onBranch({ uncommitted: ok(["src/x.ts"]), remote: { kind: "offline", reason: "x" } }))).toEqual(["dirty-code", "offline"]);
  });

  test("a merged PR excuses nothing committed after its head", () => {
    expect(codes(remote({ pr: merged(), unpushed: ok({ commits: 1, code: [] }), pendingDocs: ok(["docs/specs/x/design.md"]) }))).toEqual(["unpushed", "pending-docs"]);
  });
});

describe("what a person reads", () => {
  const sentence = (facts: CloseFacts) => closeSentence(closeVerdict(facts));
  const none = { worked: ok([]) };

  test("one golden line per place", () => {
    expect(sentence(onMain({}, none))).toBe("Yes, you can close. This session's work is on main.");
    expect(sentence(remote(none))).toBe("Yes, you can close. This session's work is on the remote in PR #12 (feat/x-pr-a), headed to main.");
    expect(sentence(remote({ ...none, pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: ["3", "4", "5"] } } }))).toBe(
      "Yes, you can close. This session's work is on the remote on feat/x-pr-a, whose PR opens when phases 3, 4 and 5 are done.");
  });

  test("it says how far the phase is, so a tick that was handed back shows", () => {
    expect(sentence(onMain())).toBe("Yes, you can close. Phase 4 has 2 of 5 tasks done, and this session's work is on main.");
    expect(sentence(onMain({}, { worked: ok([worked({ id: "3", isDone: true }), worked({ isHeld: false })]) }))).toBe(
      "Yes, you can close. Phase 3 is done, phase 4 is handed off with 2 of 5 tasks done, and this session's work is on main.");
  });

  test("a decision about work that is safe stands beside the yes", () => {
    expect(sentence(remote({ ...none, pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: [] } } }))).toBe(
      "Yes, you can close. This session's work is on the remote on feat/x-pr-a. One thing for you: every phase on feat/x-pr-a is done and its PR isn't open — say if it should be opened now.");
  });

  test("what is in the way is named without a word that only an agent understands", () => {
    const verdict = closeVerdict(remote({ unpushed: ok({ commits: 1, code: [] }) }));
    expect(sentence(remote({ worked: ok([worked({ hasNote: false })]) }))).toBe("Not yet: phase 4 has no hand-off note.");
    expect(closeSentence(verdict)).toBe("Not yet: 1 commit on feat/x-pr-a isn't on the remote.");
    expect([openLines(verdict.open), closeLine(verdict)]).toEqual([["Open: 1 commit on feat/x-pr-a isn't on the remote — spec.ts publish-docs x"], "Close: not yet"]);
    for (const [, , by, facts] of ALONE) if (by !== "person") expect(sentence(facts)).not.toMatch(/spec\.ts|—/);
  });

  test("the folder is said to go only by who starts that", () => {
    const safe: CloseVerdict = closeVerdict(remote(none));
    expect(closeSentence(safe, { folderGoes: true })).toEndWith("headed to main. This folder is removed after you close, unless something in it is nowhere else.");
    const done = { isFolderDone: true };
    expect(folderGoes(remote(done))).toBe(true);
    expect(folderGoes(onBranch({ uncommitted: ok(["docs/specs/y/a.md"]) }, done)), "Git keeps a folder with edits").toBe(false);
    expect(folderGoes(remote({ ...done, elsewhere: [{ spec: "y", phase: "1" }] }))).toBe(false);
  });
});
