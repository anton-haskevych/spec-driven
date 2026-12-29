import { describe, expect, test } from "bun:test";
import { prDoc } from "./record-factories";
import type { BoardInputs } from "../board/inputs";
import { attachPrs, attachSessions, linkedPrs, toPrCell } from "../board/joins";
import { summarizeChecks, type CheckSummary } from "../pr/checks/checks";
import type { PrRow } from "../pr/checks/rollup";
import { BUCKETS } from "../pr/checks/types";
import type { LiveSession } from "../sessions/live";
import { boardInputs, flightRow, prRow, workspaceView } from "./board-factories";
import { heldClaim, liveSession } from "./factories";
import { check, rules } from "./pr-factories";

function session(cwd: string, overrides: Partial<LiveSession> = {}): LiveSession {
  return liveSession({ sessionId: cwd, cwd, status: "busy", ...overrides });
}

function checks(counts: Partial<CheckSummary["counts"]>): CheckSummary {
  const rows = BUCKETS.flatMap((bucket) => Array.from({ length: counts[bucket] ?? 0 }, (_, index) => check({ name: `${bucket} ${index}`, bucket })));
  return summarizeChecks(rows, rules());
}

function pr(number: number, branch: string, overrides: Partial<PrRow> = {}): PrRow {
  return prRow({ number, branch, ...overrides });
}

const FOO = "/wt/crm/foo";
const workspaces = [workspaceView(FOO, []), workspaceView("/wt/crm/foo-bar", []), workspaceView("/repo", [], { branch: "main", isMain: true })];

describe("attachSessions", () => {
  const sessionsFor = (rows = [flightRow({ workspace: FOO })], sessions: BoardInputs["sessions"] = { ok: true, value: [] }) =>
    attachSessions(rows, boardInputs([], { workspaces, sessions }));

  test("joins a session started in the worktree or below it", () => {
    const [row] = sessionsFor(undefined, { ok: true, value: [session(`${FOO}/skills`, { status: "idle" })] });
    expect(row?.session).toEqual({ status: "idle", since: "2026-10-01T20:00:00.000Z" });
  });

  test("matches whole path segments: /crm/foo-bar is not inside /crm/foo", () => {
    const [row] = sessionsFor(undefined, { ok: true, value: [session("/wt/crm/foo-bar")] });
    expect(row?.session).toBeUndefined();
  });

  test("a session belongs to the deepest worktree that holds its cwd", () => {
    const nested = [...workspaces, workspaceView(`${FOO}/inner`, [])];
    const rows = attachSessions([flightRow({ workspace: FOO })], boardInputs([], { workspaces: nested, sessions: { ok: true, value: [session(`${FOO}/inner/x`)] } }));
    expect(rows[0]?.session).toBeUndefined();
  });

  test("several sessions in one worktree show the most recent", () => {
    const older = session(FOO, { sessionId: "a", status: "idle", updatedAt: new Date("2026-10-01T10:00:00Z") });
    const newer = session(FOO, { sessionId: "b", status: "busy", updatedAt: new Date("2026-10-01T19:00:00Z") });
    expect(sessionsFor(undefined, { ok: true, value: [older, newer] })[0]?.session).toEqual({ status: "busy", since: "2026-10-01T19:00:00.000Z" });
  });

  test("an unreadable sessions source makes every cell unknown; --local leaves them empty", () => {
    expect(sessionsFor(undefined, { ok: false, reason: "no dir" })[0]?.session).toEqual({ status: "unknown" });
    expect(sessionsFor(undefined, "local")[0]?.session).toBeUndefined();
  });
});

describe("toPrCell", () => {
  test("an open PR labelled hold-for-review is held, and carries an approval or a changes request", () => {
    expect(toPrCell(pr(1, "a", { labels: ["ui", "hold-for-review"], review: "approved" }))).toEqual({ number: 1, listed: true, held: true, review: "approved" });
    expect(toPrCell(pr(2, "b", { review: "changes-requested" }))).toEqual({ number: 2, listed: true, review: "changes-requested" });
  });

  test("a required review adds nothing, and a merged PR keeps only its state", () => {
    expect(toPrCell(pr(3, "c", { review: "review-required" }))).toEqual({ number: 3, listed: true });
    expect(toPrCell(pr(4, "d", { state: "MERGED", labels: ["hold-for-review"], review: "approved" }))).toEqual({ number: 4, listed: true, state: "merged" });
  });
});

describe("attachPrs", () => {
  const prsFor = (prs: PrRow[], prLinks = new Map<string, number[]>(), row = flightRow({ workspace: FOO })) =>
    attachPrs([row], boardInputs([], { workspaces, prs: { ok: true, value: prs }, prLinks }))[0];

  test("joins by the worktree's branch, open PR first", () => {
    const joined = prsFor([pr(5, "foo", { state: "MERGED" }), pr(4, "foo", { draft: true, checks: checks({ pass: 2, queued: 1 }) })]);
    expect(joined?.pr).toEqual({ number: 4, listed: true, draft: true, failing: 0, pending: 1, passing: 2, verdict: "waiting" });
  });

  test("without an open PR, the newest one shows with its state", () => {
    expect(prsFor([pr(3, "foo", { state: "CLOSED" }), pr(7, "foo", { state: "MERGED" })])?.pr).toEqual({ number: 7, listed: true, state: "merged" });
  });

  test("falls back to the PRs pr-opening.md links, newest open first", () => {
    const links = new Map([["alpha", [10, 11, 12]]]);
    expect(prsFor([pr(10, "x"), pr(11, "y", { state: "MERGED" })], links)?.pr).toMatchObject({ number: 10, listed: true });
  });

  test("a linked PR missing from both lists shows ?", () => {
    expect(prsFor([], new Map([["alpha", [9, 12]]]))?.pr).toEqual({ number: 12, listed: false });
  });

  test("no branch match and no link: no PR", () => {
    expect(prsFor([pr(1, "other")])?.pr).toBeUndefined();
  });

  test("failing checks turn the next step into fix CI; cancelled runs count as failing", () => {
    expect(prsFor([pr(1, "foo", { checks: checks({ pass: 3, fail: 1 }) })])).toMatchObject({ next: "fix CI", pr: { failing: 1 } });
    expect(prsFor([pr(1, "foo", { checks: checks({ pass: 3, cancel: 1 }) })])).toMatchObject({ next: "fix CI", pr: { failing: 1 } });
  });

  test("a ready PR with at least one check, all passing, is next to merge", () => {
    expect(prsFor([pr(1, "foo", { checks: checks({ pass: 2, skipping: 4 }) })], undefined, flightRow({ workspace: FOO, next: "ticked on branch, not merged" }))?.next).toBe("merge");
    expect(prsFor([pr(1, "foo", { draft: true, checks: checks({ pass: 2 }) })])?.next).toBe("executing");
    expect(prsFor([pr(1, "foo", { checks: checks({ pass: 2, running: 1 }) })])?.next).toBe("executing");
    expect(prsFor([pr(1, "foo", { checks: checks({ skipping: 2 }) })])?.next).toBe("executing");
  });

  test("a held PR waits for review instead of saying merge; approval or a changes request says what comes next", () => {
    const held = (overrides: Partial<PrRow>) => prsFor([pr(1, "foo", { labels: ["hold-for-review"], checks: checks({ pass: 2 }), ...overrides })])?.next;
    expect(held({})).toBe("awaiting review");
    expect(held({ checks: checks({ pass: 1, running: 1 }) })).toBe("awaiting review");
    expect(held({ review: "approved" })).toBe("approved");
    expect(held({ checks: checks({ pass: 1, fail: 1 }) })).toBe("fix CI");
    expect(held({ review: "changes-requested", checks: checks({ fail: 1 }) })).toBe("changes requested");
  });

  test("changes requested wins on any PR; an approval alone changes nothing on a PR that isn't held", () => {
    expect(prsFor([pr(1, "foo", { review: "changes-requested", checks: checks({ pass: 2 }) })])?.next).toBe("changes requested");
    expect(prsFor([pr(1, "foo", { review: "approved", checks: checks({ pass: 2 }) })])?.next).toBe("merge");
  });

  test("gh failing makes every PR cell ?; --local leaves them empty", () => {
    expect(attachPrs([flightRow({ workspace: FOO })], boardInputs([], { workspaces, prs: { ok: false, reason: "offline" } }))[0]?.pr).toBe("unknown");
    expect(attachPrs([flightRow({ workspace: FOO })], boardInputs([], { workspaces, prs: "local" }))[0]?.pr).toBeUndefined();
  });
});

describe("attachPrs while a babysitter holds the PR group", () => {
  const groupRow = (prGroup: string) => flightRow({ workspace: FOO, prGroup, next: "ticked on branch, not merged" });
  const green = [pr(1, "foo", { checks: checks({ pass: 2 }) })];
  const joined = (status: Parameters<typeof heldClaim>[0], row = groupRow("A")) =>
    attachPrs([row], boardInputs([], { workspaces, prs: { ok: true, value: green }, claims: [heldClaim(status, { spec: "alpha", phase: "pr-A" })] }))[0];

  test("the sitter of the shared PR holds every lane's row, though each names its own group", () => {
    const inputs = boardInputs([], { workspaces, prs: { ok: true, value: green }, claims: [heldClaim("live", { spec: "alpha", phase: "pr-default" })],
      prDocs: new Map([["alpha", [prDoc({ group: "default", number: 1, state: "open" })]]]) });
    expect(attachPrs([groupRow("A")], inputs)[0]).toMatchObject({ next: "babysitting" });
  });

  test("a live, remote or unreadable PR claim shows the PR as babysitting, not to merge", () => {
    for (const status of ["live", "remote", "unknown"] as const) expect(joined(status)).toMatchObject({ next: "babysitting", pr: { number: 1, babysitting: true } });
  });

  test("a closed claim, or another group's, leaves the verdict as it is", () => {
    expect(joined("closed")?.next).toBe("merge");
    expect(joined("live", groupRow("B"))?.next).toBe("merge");
  });
});

describe("toPrCell", () => {
  test("an open PR carries its check counts, failing including cancelled", () => {
    expect(toPrCell(pr(4, "foo", { draft: true, checks: checks({ pass: 2, fail: 1, cancel: 1, queued: 1, running: 2 }) }))).toEqual({ number: 4, listed: true, draft: true, failing: 2, pending: 3, passing: 2, verdict: "red" });
  });

  test("an open PR without checks is just its number", () => {
    expect(toPrCell(pr(4, "foo"))).toEqual({ number: 4, listed: true });
  });

  test("a merged or closed PR carries its state, not its checks", () => {
    expect(toPrCell(pr(7, "foo", { state: "MERGED", checks: checks({ fail: 1 }) }))).toEqual({ number: 7, listed: true, state: "merged" });
    expect(toPrCell(pr(8, "foo", { state: "CLOSED" }))).toEqual({ number: 8, listed: true, state: "closed" });
  });
});

describe("linkedPrs", () => {
  test("the listed PRs a spec links, open first, each group newest link first", () => {
    const prs = [pr(10, "a"), pr(11, "b", { state: "MERGED" }), pr(12, "c"), pr(13, "d", { state: "CLOSED" }), pr(99, "e")];
    expect(linkedPrs(prs, [10, 11, 12, 13, 14]).map((row) => row.number)).toEqual([12, 10, 13, 11]);
  });

  test("nothing listed, nothing linked", () => {
    expect(linkedPrs([pr(1, "a")], [2])).toEqual([]);
    expect(linkedPrs([pr(1, "a")], [])).toEqual([]);
  });
});
