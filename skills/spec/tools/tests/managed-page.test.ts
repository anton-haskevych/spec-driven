import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { indexBoardClaims } from "../board/claim-index";
import type { RuntimeBoardInputs } from "../board/load";
import type { RuntimeBoardClaim } from "../board/runtime-claim-inputs";
import { loadManagedPage } from "../page/managed";
import { planSourceOf } from "../plan/read-plans";
import { observations } from "./claims-managed-fixture";
import { claude, floor, pageWriter } from "./managed-page";
import { pageInputs } from "./page-fixture";
import { sessionDoc } from "./record-factories";
import { claimant, claimDocument, otherCodexSource } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let dir: string;
beforeEach(() => {
  tree = createTree("managed-page-");
  dir = realpathSync(tree.root);
});
afterEach(() => tree.cleanup());

const spec = "schedule-fixes";
const host = hostname();
const recent = { spec, lastWriteAt: "2026-11-13T19:59:00Z" };

function fixture(own = claimant, claims: RuntimeBoardClaim[] = []) {
  const runner = gitStub({ commonDir: join(dir, ".git"), answers: [
    [["git", "remote"], { stdout: "" }],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + dir + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }],
  ] });
  const { sessions, claims: legacyClaims, ownSessionId, ...base } = pageInputs();
  const writer = pageWriter(dir, tree, runner, async () => ({ ok: true, value: inputs }), own);
  const inputs: RuntimeBoardInputs = {
    ...observations(dir, own), ...base,
    currentPath: dir, thisHost: host, worktreePaths: [dir], snapshot: writer.snapshot,
    claims, claimsByPhase: indexBoardClaims(claims), remoteDocuments: [], prs: { ok: true, value: [] },
    sessionDocs: [sessionDoc({ ...recent, ref: own, host })],
  };
  return { ...writer, inputs };
}

test("page, cards and board use the retained qualified claim, ignoring cross-host and cross-source ID collisions", async () => {
  const document = claimDocument({ spec, phase: "3", ref: claude, workspace: dir });
  const { inputs, generation, deps } = fixture(claude, [{ document, status: "live", claim: document.claim }]);
  inputs.sessionDocs = [
    sessionDoc({ ...recent, ref: claude, who: "Claude", host: host.toUpperCase() }),
    sessionDoc({ ...recent, ref: claimant, who: "Inactive", host }),
    sessionDoc({ ...recent, ref: claude, who: "Remote", host: "desktop" }),
    sessionDoc({ ...recent, ref: claimant, host: "old", lastWriteAt: "2026-11-10T19:59:00Z" }),
  ];
  const result = await loadManagedPage(dir, { generation }, deps);
  if (!result.ok) throw Error(result.reason);
  const { cards, sessions, board } = result.value;
  expect(sessions.map((s) => [s.person, s.phase])).toEqual([["Claude", "3"], ["Remote", undefined]]);
  expect(cards.find((card) => card.id === "c90")?.sessions).toEqual(sessions);
  expect(board.lanes.inFlight.find((row) => row.phase === "3")?.session?.status).toBe("idle");
  expect(existsSync(join(dir, ".git/spec-board/page"))).toBeFalse();
});

test("a remote registration gets a phase only from that user, machine, source and spec", async () => {
  const ref = { source: otherCodexSource, id: claimant.id };
  const document = claimDocument({ spec, phase: "2", ref });
  const holder = { user: "Alex", host: "desktop" };
  const { generation, deps, inputs } = fixture(claimant, [
    { document, status: "remote", claim: document.claim, holder, sha: "a".repeat(40) },
  ]);
  const remote = sessionDoc({ ...recent, ref, who: holder.user, host: "Desktop" });
  inputs.sessionDocs = [remote, { ...remote, who: "Other" }, { ...remote, host: "laptop" },
    { ...remote, ref: claimant }, { ...remote, spec: "other" }];
  const result = await loadManagedPage(dir, { generation }, deps);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.sessions.map((s) => s.phase)).toEqual(["2", undefined, undefined, undefined, undefined]);
});

test("a cached page keeps pending warnings and leaves ambiguous session phases unset", async () => {
  const claims = ["2", "3"].map((phase) => {
    const document = claimDocument({ spec, phase, workspace: dir });
    return { document, claim: document.claim, status: "live" } as const;
  });
  const { generation, deps, inputs } = fixture(claimant, claims);
  const { record } = inputs.plans;
  if (record.kind !== "read") throw Error("missing record");
  inputs.plans = planSourceOf({ ...record, live: false, offline: "offline" }, 1);
  const result = await loadManagedPage(dir, { generation }, deps);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.sessions).toHaveLength(1);
  expect(result.value.sessions[0]).not.toHaveProperty("phase");
  expect(result.value.board.footer.observation).toEqual([
    expect.stringContaining("Board record cached"), "1 pending board change on this machine",
  ]);
  expect(result.value.cards.find((card) => card.id === "c90")?.question?.id).toBe("q12");
});

test("detached callers, stale generations and a pending legacy page are refused before any board read", async () => {
  const { generation, deps } = fixture();
  let reads = 0;
  deps.read = async () => { reads++; return { ok: false, reason: "unexpected read" }; };
  expect((await loadManagedPage(dir, { generation }, { ...deps, env: {} })).ok).toBeFalse();
  expect((await loadManagedPage(dir, { generation: crypto.randomUUID() }, deps)).ok).toBeFalse();
  tree.write(".git/spec-board/page/running.json", "{}");
  expect((await loadManagedPage(dir, { generation }, deps)).ok).toBeFalse();
  expect(reads).toBe(0);
});

test("a model is withheld if coverage, checkout, layout, session or writer generation changed", async () => {
  const { generation, deps, inputs, snapshot } = fixture();
  const request = { generation };
  for (const changed of [
    { snapshot: { ...snapshot, coverage: [] } }, { currentPath: "/" }, { thisHost: "another-machine" },
    { plans: planSourceOf({ kind: "newer", layout: 999 }) }, { remoteDocuments: undefined },
  ]) {
    const result = await loadManagedPage(dir, request, { ...deps, read: async () => ({ ok: true, value: { ...inputs, ...changed } }) });
    expect(result.ok).toBeFalse();
  }
  deps.refreshSessions = async () => ({ ok: true, value: { ...snapshot, sessions: [] } });
  expect(await loadManagedPage(dir, request, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("missing or moved") });
  deps.refreshSessions = async () => {
    tree.write(floor, "{}");
    return { ok: true, value: snapshot };
  };
  const failed = await loadManagedPage(dir, request, deps);
  expect(failed.ok).toBeFalse();
  if (!failed.ok) expect(failed.reason).toContain("writer contract");
});
