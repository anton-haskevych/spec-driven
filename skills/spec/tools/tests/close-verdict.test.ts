import { describe, expect, test } from "bun:test";
import { closeSentence, closeLine } from "../close/sentence";
import { closeVerdict, type BlockerCode, type CloseFacts, type PrFact } from "../close/verdict";

const ok = <T>(value: T) => ({ ok: true as const, value });
const failed = (reason: string) => ({ ok: false as const, reason });

function onBranch(extra: Partial<CloseFacts> = {}): CloseFacts {
  return {
    spec: "x",
    specDir: "docs/specs/x/",
    also: [],
    branch: "feat/x-pr-a",
    defaultBranch: "main",
    place: "branch",
    docs: "main",
    origin: { kind: "fresh" },
    board: ok(undefined),
    uncommitted: ok([]),
    unpushed: ok({ commits: 0, code: [] }),
    pendingDocs: ok([]),
    pr: { kind: "found", branch: "feat/x-pr-a", number: 12, state: "open", base: "main", codeAfterMerge: ok(false) },
    ...extra,
  };
}

const onMain = (extra: Partial<CloseFacts> = {}): CloseFacts => {
  const { pr: _pr, pendingDocs: _pending, ...rest } = onBranch({ branch: "main", place: "main", ...extra });
  return { ...rest, ...(extra.pr ? { pr: extra.pr } : {}), ...(extra.pendingDocs ? { pendingDocs: extra.pendingDocs } : {}) };
};

const merged = (extra: Partial<Extract<PrFact, { kind: "found" }>> = {}): PrFact => ({
  kind: "found",
  branch: "feat/x-pr-a",
  number: 12,
  state: "merged",
  base: "main",
  codeAfterMerge: ok(false),
  ...extra,
});

const code = (facts: CloseFacts) => {
  const verdict = closeVerdict(facts);
  return verdict.kind === "blocked" ? verdict.blocker.code : verdict.kind;
};

describe("closeVerdict: safe", () => {
  test("the main checkout with nothing left is main", () => {
    expect(closeVerdict(onMain())).toEqual({ kind: "main" });
  });

  test("a branch with an open PR is that PR", () => {
    expect(closeVerdict(onBranch())).toEqual({ kind: "pr", branch: "feat/x-pr-a", pr: 12 });
  });

  test("a branch mid-group with no PR is unopened, naming the open phases", () => {
    const facts = onBranch({ pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: ["4", "5"] } } });
    expect(closeVerdict(facts)).toEqual({ kind: "unopened", branch: "feat/x-pr-a", opensAfter: ["4", "5"] });
  });

  test("a merged PR with nothing after it is main, even with the branch's commits on no remote", () => {
    expect(closeVerdict(onBranch({ pr: merged() }))).toEqual({ kind: "main" });
  });

  test("a lane merged back reads its spec branch's PR", () => {
    const facts = onBranch({
      branch: "feat/x-pr-b",
      place: "lane",
      lane: ok({ specBranch: "feat/x", mergedBack: true }),
      pr: { kind: "none", branch: "feat/x", group: { openPhases: ["6"] } },
    });
    expect(closeVerdict(facts)).toEqual({ kind: "unopened", branch: "feat/x", opensAfter: ["6"] });
  });

  test("other specs' docs and the project ledger never block", () => {
    const facts = onBranch({ uncommitted: ok(["docs/specs/goal-paths/design.md", "docs/specs/_ledger/gotcha-x.md"]) });
    expect(code(facts)).toBe("pr");
  });

  test("uncommitted code in the main checkout never blocks", () => {
    expect(code(onMain({ uncommitted: ok(["src/app.ts"]) }))).toBe("main");
  });
});

const BLOCKING_ALONE: Array<[BlockerCode, CloseFacts]> = [
  ["unreadable", onBranch({ uncommitted: failed("git status failed: x") })],
  ["dirty-docs", onBranch({ uncommitted: ok(["docs/specs/x/design.md"]) })],
  ["dirty-docs", onBranch({ uncommitted: ok(["docs/specs/x/research/phase-2/"]) })],
  ["dirty-docs", onBranch({ uncommitted: ok(["docs/"]) })],
  ["dirty-docs", onBranch({ also: ["docs/specs/_backlog/idea.md"], uncommitted: ok(["docs/specs/_backlog/idea.md"]) })],
  ["dirty-code", onBranch({ uncommitted: ok(["src/x.ts"]) })],
  ["offline", onBranch({ origin: { kind: "offline", reason: "could not resolve host" } })],
  ["slow", onBranch({ origin: { kind: "slow", reason: "timed out after 5000 ms" } })],
  ["unreadable", onBranch({ unpushed: failed("git rev-list failed: x") })],
  ["code-on-main", onMain({ unpushed: ok({ commits: 1, code: ["src/app.ts"] }) })],
  ["unpushed", onMain({ unpushed: ok({ commits: 2, code: [] }) })],
  ["unpushed", onBranch({ unpushed: ok({ commits: 1, code: [] }) })],
  ["unreadable", onBranch({ pendingDocs: failed("git diff failed: x") })],
  ["pending-docs", onBranch({ pendingDocs: ok(["docs/specs/x/design.md"]) })],
  ["pending-board", onBranch({ board: ok({ n: 1, state: "unsent" }) })],
  ["unreadable", onBranch({ board: failed("no hub") })],
  ["unreadable", onBranch({ place: "lane", lane: failed("can't read the record") })],
  ["not-merged-back", onBranch({ place: "lane", lane: ok({ specBranch: "feat/x", mergedBack: false }) })],
  ["unreadable", onBranch({ pr: { kind: "failed", reason: "gh: not logged in" } })],
  ["pr-closed", onBranch({ pr: merged({ state: "closed" }) })],
  ["pr-base", onBranch({ pr: merged({ state: "open", base: "feat/other" }) })],
  ["unreadable", onBranch({ pr: merged({ codeAfterMerge: failed("git log failed: x") }) })],
  ["code-after-merge", onBranch({ pr: merged({ codeAfterMerge: ok(true) }) })],
  ["pr-not-opened", onBranch({ pr: { kind: "none", branch: "feat/x-pr-a", group: { openPhases: [] } } })],
  ["no-pr-group", onBranch({ pr: { kind: "none", branch: "feat/x-pr-a" } })],
];

describe("closeVerdict: blocked", () => {
  for (const [index, [expected, facts]] of BLOCKING_ALONE.entries()) {
    test(`case ${index}: ${expected} blocks on its own`, () => {
      expect(code(facts)).toBe(expected);
    });
  }

  test("this spec's dirty docs come before everything else", () => {
    const facts = onBranch({ uncommitted: ok(["src/x.ts", "docs/specs/x/design.md"]), origin: { kind: "offline", reason: "x" }, pr: { kind: "failed", reason: "y" } });
    expect(code(facts)).toBe("dirty-docs");
  });

  test("a change that waits for the board keeps no session open: it is saved here and its commit is on the remote", () => {
    expect(closeVerdict(onMain({ board: ok({ n: 2, state: "waits" }) }))).toEqual({ kind: "main" });
  });

  test("a merged PR excuses nothing committed after its head", () => {
    expect(code(onBranch({ pr: merged(), unpushed: ok({ commits: 1, code: [] }) }))).toBe("unpushed");
    expect(code(onBranch({ pr: merged(), pendingDocs: ok(["docs/specs/x/design.md"]) }))).toBe("pending-docs");
  });

  test("the main checkout's code commits are named before its doc commits", () => {
    expect(code(onMain({ unpushed: ok({ commits: 3, code: ["src/a.ts"] }) }))).toBe("code-on-main");
  });
});

describe("closeSentence", () => {
  test("one golden line per form", () => {
    expect(closeSentence({ kind: "main" })).toBe(
      "I wrote everything I learned into the docs, reconciled and pushed them to main; all my work is on the remote. Yes, you can close.",
    );
    expect(closeSentence({ kind: "pr", branch: "feat/x-pr-a", pr: 1412 })).toBe(
      "I wrote everything I learned into the docs and reconciled them; they and my code are on the remote in PR #1412 (feat/x-pr-a), headed to main. Yes, you can close.",
    );
    expect(closeSentence({ kind: "unopened", branch: "feat/x-pr-a", opensAfter: ["5"] })).toBe(
      "I wrote everything I learned into the docs and reconciled them; they and my code are on the remote on feat/x-pr-a, whose PR opens when phase 5 is done. Yes, you can close.",
    );
    expect(closeSentence({ kind: "blocked", blocker: { code: "pr-closed", thing: "PR #3 was closed", next: "say where the work goes" } })).toBe(
      "Not yet: PR #3 was closed — say where the work goes.",
    );
  });

  test("names several open phases as a list", () => {
    expect(closeSentence({ kind: "unopened", branch: "b", opensAfter: ["3", "4", "5"] })).toContain("whose PR opens when phases 3, 4 and 5 are done");
    expect(closeSentence({ kind: "unopened", branch: "b", opensAfter: ["4", "5"] })).toContain("phases 4 and 5 are done");
  });

  test("the close line says safe or names the blocker", () => {
    expect(closeLine({ kind: "pr", branch: "feat/x-pr-a", pr: 12 })).toBe("Close: safe · PR #12 (feat/x-pr-a)");
    expect(closeLine({ kind: "blocked", blocker: { code: "offline", thing: "origin is unreachable", next: "I'll push when it's back" } })).toBe(
      "close-check: origin is unreachable — I'll push when it's back",
    );
  });
});
