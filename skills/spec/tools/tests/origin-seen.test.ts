import { afterEach, beforeEach, expect, test } from "bun:test";
import { originSeen } from "../close/origin-seen";
import { gitAt } from "../core/git";
import { bookkeeping, change } from "../hub/change";
import { openHub, type Hub } from "../hub/open";
import { workHere } from "../sessions/phase-folders";
import { storeTips } from "../sync/tips";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { valueOf } from "./hub-fixture";
import { storeMergedPull } from "./merged-pull";
import { gitStub, STUB_ORIGIN } from "./stub-runner";

// What closing takes for "on origin" without asking origin.

const BRANCH = "feat/x", REF = `refs/remotes/origin/${BRANCH}`, TIP = "a".repeat(40), LOOKED = 1_000_000_000_000, PROJECT_DIR = "/crm";
let hub: Hub, project: string;
beforeEach(() => {
  hub = valueOf(openHub());
  project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: PROJECT_DIR, origin: STUB_ORIGIN }));
});
afterEach(() => {
  valueOf(change(hub, (db) => {
    for (const table of ["synced", "branches", "claims", "phase_folders", "pulls"]) db.run(`DELETE FROM ${table}`);
    return { ok: true, value: undefined, events: "bookkeeping" };
  }));
  hub.close();
});

// A look at origin, which has the branch or not.
function look(has: boolean) {
  const lease = valueOf(bookkeeping.takeLease(hub, `sync ${project}`, "round", LOOKED, 1))!;
  valueOf(storeTips(hub, project, { branches: has ? [{ name: BRANCH, tip: TIP, person: "anton", subject: "x" }] : [], has: new Map([[BRANCH, has]]) }, LOOKED, lease));
  bookkeeping.markRead(hub, project, { record: LOOKED, claims: LOOKED, main: LOOKED });
  bookkeeping.giveBackLease(hub, lease);
}

// `movedAt`: when the clone's own ref of the branch last moved. Absent: it has none.
const seen = (movedAt?: number, isHere = true) => originSeen(gitAt(PROJECT_DIR, gitStub({ commonDir: "/crm/.git", branch: BRANCH, answers: [
  [["git", "rev-parse", "--verify", "-q", REF], movedAt === undefined ? { code: 1 } : { stdout: "b" }],
  [["git", "reflog", "show", "-1", "--date=unix", "--format=%gd", REF], { stdout: `${REF}@{${(movedAt ?? 0) / 1000}}` }],
  [["git", "cat-file", "-e", `${TIP}^{commit}`], { code: isHere ? 0 : 1 }],
  [["git", "cat-file", "-e", "merge^{commit}"], {}],
  ...["before", "after"].map((tip) => [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "merge", tip], { code: tip === "after" ? 0 : 1 }] as const),
] })), "s1");
const tipsOf = (...of: Parameters<typeof seen>) => valueOf(seen(...of)).tipsOf(BRANCH);

test("a branch that was deleted on origin counts for nothing, though this clone still has its ref", () => {
  look(true);
  expect(tipsOf(LOOKED - 60_000)).toEqual([TIP]);
  look(false);
  expect(tipsOf(LOOKED - 60_000)).toEqual([]);
  look(true);
  expect(tipsOf(LOOKED - 60_000), "it is there again").toEqual([TIP]);
});

test("what this clone pushed after the last look counts, and an old ref of a branch nobody saw doesn't", () => {
  look(false);
  expect(tipsOf(LOOKED + 5_000)).toEqual([REF]);
  expect(tipsOf(LOOKED - 5_000)).toEqual([]);
  look(true);
  expect(tipsOf(LOOKED - 5_000, false), "another clone saw a commit that this one lacks").toEqual([REF]);
});

test("before the first look nothing is known, and GitHub answers for itself", () => {
  expect(seen().ok).toBe(false);
  look(true);
  expect(valueOf(seen()).prOf(BRANCH, "before").ok).toBe(false);
});

test("a merged PR decides about a branch until the commit has its merge, and its head stays known", () => {
  look(true);
  valueOf(change(hub, (db) => (db.run("UPDATE synced SET prs_at = ? WHERE project = ?", [LOOKED, project]), { ok: true, value: undefined, events: "bookkeeping" })));
  storeMergedPull(hub, project, BRANCH, "merge");
  const origin = valueOf(seen()), numberAt = (tip: string | undefined) => valueOf(origin.prOf(BRANCH, tip))?.number;
  expect([numberAt("before"), numberAt(undefined), numberAt("after"), origin.mergedHeadOf(BRANCH)]).toEqual([7, 7, undefined, "shipped"]);
});

test("commits leave by themselves only from the folder of the session's own phase, without a key and not into a review", () => {
  look(true);
  const leaves = (held?: { what: string; wayOut: string }, head = "before") => valueOf(seen()).leavesByItself({ branch: BRANCH, head, ...(held && { held }) });
  expect(leaves()).toBe(false);
  const holder = claim({ spec: "x", phase: "1", sessionId: "s1", workspace: PROJECT_DIR });
  putClaim(hub, project, holder, { user: "anton", host: "another" });
  valueOf(workHere(hub, { project, spec: "x", phase: "1", session: "s1", folder: PROJECT_DIR, person: "anton", host: "mac" }));
  expect(leaves()).toBe(false);
  putClaim(hub, project, holder, { user: "anton", host: "MAC" });
  expect(leaves()).toBe(true);
  expect(leaves({ what: "a key", wayOut: "take it out" })).toBe(false);
  storeMergedPull(hub, project, BRANCH, "merge");
  expect([leaves(), leaves(undefined, "after")], "its PR is merged, and only a commit that has the merge goes").toEqual([false, true]);
  valueOf(change(hub, (db) => (db.run("INSERT OR REPLACE INTO pulls (project, number, branch, state, draft, seen_at) VALUES (?, 7, ?, 'OPEN', 0, 1)", [project, BRANCH]), { ok: true, value: undefined, events: "bookkeeping" })));
  expect(leaves()).toBe(false);
});
