import { expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import type { RuntimeBoardInputs } from "../board/load";
import { boardFor, offerFor } from "../board/people";
import { renderBoard } from "../board/render";
import { buildRuntimeBoard } from "../board/runtime-board";
import type { RuntimeBoardClaim } from "../board/runtime-claim-inputs";
import { planSourceOf } from "../plan/read-plans";
import { viewOfTexts } from "../record/view";
import { boardInputs, NOW, specFixture, workspaceView } from "./board-factories";
import { runtimeBoardClaim as held, runtimeInputs } from "./board-runtime-factories";
import { phaseEdges, phaseState } from "./factories";
import { sessionDoc, phaseDoc, task, joinedDocs } from "./record-factories";
import { viewOf } from "./fake-record";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const phase = (id: string) => phaseState({ id, edges: phaseEdges({ declared: true, needs: [], pr: "A" }) });
const alpha = specFixture("alpha", { phases: [phase("1"), phase("2"), phase("3")], meta: { owner: "Anton", focus: "must" } });
const beta = specFixture("beta", { phases: [phase("1")], meta: { owner: "Taras", focus: "could" } });
const tree = workspaceView("/wt", [], { branch: "feat/alpha-pr-a" });
const base = boardInputs([alpha, beta], {
  thisHost: "laptop", workspaces: [tree], worktreePaths: ["/repo", "/wt", "/wt/nested"],
  prs: { ok: true, value: [] }, sessions: { ok: true, value: [] },
});
const coverage = [codexSource, claudeSource, otherCodexSource].map((source) => ({ source, state: "complete" as const }));
const collision = { source: otherCodexSource, id: claimant.id };
const before = "2026-09-20T12:00:00.000Z";

function observation(overrides: Partial<RuntimeBoardInputs> = {}): RuntimeBoardInputs {
  return runtimeInputs(base, { snapshot: { sessions: [], coverage }, ...overrides });
}

test("complete reads keep the same v3 board, ranking and text on either host", () => {
  const legacy = buildBoard(base, NOW, "Anton");
  const actual = buildRuntimeBoard(observation(), NOW, "Anton");
  expect(JSON.parse(JSON.stringify(actual))).toEqual(JSON.parse(JSON.stringify(legacy)));
  expect(renderBoard(actual)).toBe(renderBoard(legacy));
  expect(actual.version).toBe(3);
  expect(offerFor(actual, "me").lanes.ready.map(({ spec }) => spec)).toEqual(["alpha", "alpha", "alpha"]);
});

test("person and focus attribution use qualified claims, local documents and the full set before filtering", () => {
  const claimed = runtimeSession(claimant, { name: "primary" });
  const other = runtimeSession(collision, { name: "second" });
  const inputs = observation({
    snapshot: { sessions: [claimed, other], coverage },
    claims: [held("live", { ref: claimant, phase: "2" })],
    sessionDocs: [
      sessionDoc({ host: "laptop", ref: collision, spec: "beta", mode: "review" }),
      sessionDoc({ host: "laptop", ref: claimant, spec: "alpha", mode: "execute" }),
    ],
  });
  const board = buildRuntimeBoard(inputs, NOW, "Anton", undefined, "me");
  const sessions = board.people?.[0]?.sessions;
  expect(sessions).toEqual([
    expect.objectContaining({ label: "primary", spec: "alpha", sub: "execute", phase: "2" }),
    expect.objectContaining({ label: "second", spec: "beta", sub: "review" }),
  ]);
  expect(sessions?.[1]).not.toHaveProperty("phase");
  expect(boardFor(board, "Taras").lanes.focus).toMatchObject([{ spec: "beta", position: 2, sessions: [{ label: "second" }] }]);
  expect(board.people?.[0]?.onNow.map((claim) => claim.phase)).toEqual(["2"]);
});

test("a remote session matches only its machine, holder, source, id and spec", () => {
  const remote = held("remote", { claimedAt: before, ref: claimant });
  const doc = sessionDoc({ host: "desktop", ref: claimant, who: "Anton", spec: "alpha" });
  const build = (overrides = {}) => buildRuntimeBoard(observation({
    claims: [remote], sessionDocs: [{ ...doc, ...overrides }],
    snapshot: { sessions: [runtimeSession(claimant)], coverage },
  }), NOW, "Anton");
  const view = build();
  expect(view.lanes.focus[0]?.work[0]).toMatchObject({ claims: [], sessions: [{ phase: "1", host: "desktop" }] });
  const withTree = buildRuntimeBoard(observation({ claims: [remote], sessionDocs: [doc],
    joinedActivity: new Map([["alpha#1", { wipIn: ["/wt"], tickedIn: [] }]]) }), NOW, "Anton", undefined, "me");
  expect(renderBoard(withTree, { lane: "flight" })).toMatch(/wt.*Anton@desktop.*Codex/);
  expect(withTree.people?.[0]?.sessions).toMatchObject([{ app: "Codex", status: "unknown", phase: "1", host: "desktop" }]);
  expect(view.lanes.inFlight[0]?.session).toEqual({ status: "remote", since: before });
  expect(view.lanes.needsYou).toContainEqual(expect.objectContaining({ kind: "remote-claim", holder: "Anton@desktop" }));
  const rendered = renderBoard(view, { readOnly: true });
  expect(rendered).toContain("Anton@desktop");
  expect(rendered).not.toMatch(/take it over|\/spec execute/);
  for (const other of [{ ref: collision }, { host: "elsewhere" }, { who: "Taras" }, { spec: "beta" }]) {
    expect(build(other).lanes.focus[0]?.work[0]?.claims).toEqual([{ phase: "1", since: before, host: "desktop", app: "Codex" }]);
  }
});

test("idle claims and tree exclusion distinguish equal ids, same-host sources and parked continuations", () => {
  const mine = runtimeSession(claimant, { cwd: "/wt", name: "mine", status: "busy" });
  const idle = runtimeSession(collision, { cwd: "/wt", name: "waiting", changedAt: before, continuation: claimant });
  const claims = [held("live", { workspace: "/wt" }), held("live", { workspace: "/wt", phase: "2", ref: collision, sessionName: "waiting" })];
  const board = buildRuntimeBoard(observation({ claims, snapshot: { sessions: [mine, idle], coverage } }), NOW, "Anton", claimant);
  expect(board.lanes.needsYou.filter((row) => row.kind === "idle-claim")).toEqual([
    { kind: "idle-claim", session: "waiting", phases: ["2"], since: before, spec: "alpha" },
  ]);
  expect(board.lanes.ready[0]).toMatchObject({ phase: "3", treeBusy: "after alpha 2 (waiting)", safe: false });
  const own = buildRuntimeBoard(observation({ claims: claims.slice(0, 1), snapshot: { sessions: [mine], coverage } }), NOW, "Anton", claimant);
  expect(own.lanes.ready[0]?.safe).toBe(true);
});

test("tree hints use the deepest registered worktree and never discard a different source", () => {
  const other = runtimeSession(collision, { cwd: "/wt", name: "different", status: "busy" });
  const build = (cwd: string) => buildRuntimeBoard(observation({ snapshot: { sessions: [{ ...other, cwd }], coverage } }), NOW, "Anton", claimant);
  expect(build("/wt").lanes.ready[0]?.treeBusy).toContain("different");
  expect(build("/wt/nested/path").lanes.ready[0]?.treeBusy).toBeUndefined();
});

test("healthy observations survive an unavailable source with cache, queue and partial warnings on a single lane", () => {
  const plans = planSourceOf({ kind: "read", view: viewOfTexts(new Map(), { kind: "absent" }), live: false, ageMs: 300_000 }, 2);
  const claims: RuntimeBoardClaim[] = [held("live"), held("unknown", { ref: collision, phase: "2" })];
  const board = buildRuntimeBoard(observation({
    claims, plans, snapshot: { sessions: [runtimeSession()], coverage: [
      { source: codexSource, state: "complete" }, { source: otherCodexSource, state: "unavailable", reason: "offline" },
    ] },
  }), NOW);
  expect(board.lanes.inFlight.map((row) => row.session?.status)).toEqual(["idle", "unknown"]);
  expect(board.lanes.needsYou.some((row) => row.kind === "claim")).toBe(false);
  expect(board.footer.sessions).toContain(otherCodexSource.key);
  expect(board.lanes.ready.some((row) => row.safe)).toBe(false);
  const text = renderBoard(board, { lane: "ready", readOnly: true });
  expect(text).toContain("offline");
  expect(text).toContain("cached");
  expect(text).toContain("2 pending");
});

test("unconfirmed origin, a closed claim and unpushed work show context without advertising managed operations", () => {
  const board = buildRuntimeBoard(observation({
    claims: [held("closed", { sessionName: "finished" })], remoteDocuments: undefined,
    mainAhead: { branch: "main", commits: 1, since: before, conflict: true },
    counts: { ...base.counts, merged: 2 },
  }), NOW);
  expect(board.lanes.ready.every((row) => !row.safe)).toBe(true);
  const text = renderBoard(board, { readOnly: true });
  expect(text).toContain("Remote claims not checked");
  expect(text).toContain("conflicts with origin");
  expect(text).toContain("finished");
  expect(text).toContain("2 merged trees");
  expect(text).not.toMatch(/spec\.ts|resume or release|prune/);
});

test("filtering to an owner never turns a tree touching two specs into evidence for one", () => {
  const board = buildRuntimeBoard(observation({
    workspaces: [workspaceView("/wt", [alpha, beta])],
    snapshot: { sessions: [runtimeSession(claimant, { name: "untitled", cwd: "/wt" })], coverage },
  }), NOW, "Anton", undefined, "me");
  expect(boardFor(board, "me").lanes.focus).toMatchObject([{ spec: "alpha", sessions: [] }]);
  expect(board.people?.[0]?.sessions?.[0]?.spec).toBeUndefined();
  expect(boardFor(board, "Taras").footer.otherSessions).toBeUndefined();
  expect(boardFor(board, "me").footer.otherSessions).toMatchObject([{ label: "untitled" }]);
});

test("a phase in the cloud has a mark, its tasks and its last push, and is counted there and nowhere else", () => {
  const cloud = { source: claudeSource, id: "cloud-1a2b3c4d" };
  const claims = [held("unknown", { ref: cloud, phase: "1" }), held("live", { ref: claimant, phase: "2" })];
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", [phaseDoc({ id: "1", tasks: [task({ id: "1.1", done: true }), task({ id: "1.2" })] })])) });
  const branch = "cloud/alpha-1-1a2b3c4d";
  const here = { cloudProviders: new Map([[branch, "codex" as const]]), cloudPushes: new Map([[branch, NOW.getTime() - 6 * 60_000]]) };
  const board = buildRuntimeBoard(observation({ claims, plans, ...here }), NOW, "Anton", undefined, "me");
  const text = renderBoard(board);
  expect(text).toContain("1 in flight · 1 in the cloud · ");
  expect(text).toMatch(/☁ alpha · 1 .*Codex Cloud +pushed 6m ago +\S+ +1 of 2 tasks done/);
  expect(text).toContain("alpha 1 · claimed");
  expect(text.match(/claimed .*? ago in Codex Cloud/g)).toHaveLength(1);
  // Nobody here knows the pushes of a worker that another computer started.
  const theirs = { ...held("unknown", { ref: cloud, phase: "1" }), status: "remote" as const, holder: { user: "taras", host: "tmac" } };
  expect(renderBoard(buildRuntimeBoard(observation({ ...here, claims: [theirs as (typeof claims)[number]] }), NOW))).toMatch(/☁ alpha · 1 .*provider unknown +— /);
});

test("without a cloud worker the head of the board says nothing about the cloud", () => {
  expect(renderBoard(buildRuntimeBoard(observation({ claims: [held("live", { ref: claimant, phase: "2" })] }), NOW))).not.toContain("cloud");
});

test("a complete daemon list cannot clear missing Desktop evidence on this computer", () => {
  const doc = sessionDoc({ host: "Laptop", spec: "alpha", ref: claimant, lastWriteAt: NOW.toISOString() });
  const view = (overrides: Partial<RuntimeBoardInputs>) => buildRuntimeBoard(observation({ sessionDocs: [doc], ...overrides }), NOW);
  const betaSafe = (board: ReturnType<typeof view>) => board.lanes.ready.find(row => row.spec === "beta")?.safe;
  const empty = view({});
  expect(betaSafe(empty)).toBe(false);
  expect(empty.footer.sessions).toContain("Codex");
  expect(betaSafe(view({ snapshot: { coverage, sessions: [runtimeSession(claimant, { cwd: "/other" })] } }))).toBe(false);
  expect(betaSafe(view({ snapshot: { coverage, sessions: [runtimeSession()] } }))).toBe(true);
  expect(betaSafe(view({ sessionDocs: [{ ...doc, host: "elsewhere" }] }))).toBe(true);
  const sessionDocs = [{ ...doc, lastWriteAt: new Date(+NOW - 86_400_000).toISOString() }];
  expect(betaSafe(view({ sessionDocs }))).toBe(true);
  expect(betaSafe(view({ sessionDocs, claims: [held("unknown")] }))).toBe(false);
});

test("holders outrank stale titles and unmatched reports never imply activity", () => {
  const report = sessionDoc({ host: "laptop", spec: "alpha", ref: collision, mode: "review", lastWriteAt: NOW.toISOString() });
  const inputs = observation({
    snapshot: { coverage, sessions: [runtimeSession(claimant, { name: "alpha execute 1", status: "busy" })] },
    claims: [held("live", { phase: "2", sessionName: "alpha execute 1" })], sessionDocs: [report],
  });
  const board = buildRuntimeBoard(inputs, NOW, "Anton", undefined, "me");
  expect(board.people?.[0]?.sessions).toMatchObject([
    { app: "Codex", phase: "2", status: "busy" },
    { app: "Codex", sub: "review", status: "unknown" },
  ]);
  expect(board.people?.[0]?.sessions?.[1]?.phase).toBeUndefined();
  const text = renderBoard(board);
  expect(text).toContain("execute 2");
  expect(text).not.toContain("execute 1");
  expect(text).toContain("last reported");
  expect(renderBoard(board, { lane: "flight" })).toContain("Codex");
  const withoutFocus = { ...inputs, nodes: new Map(), workspaces: [], claims: [], claimsByPhase: new Map() };
  expect(renderBoard(buildRuntimeBoard(withoutFocus, NOW))).toContain("review");
});
