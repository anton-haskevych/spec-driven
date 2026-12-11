import { expect, test } from "bun:test";
import { indexBoardClaims } from "../board/claim-index";
import { attributeRuntimeSessions, type RuntimeAttributionInputs } from "../board/runtime-attribution";
import { runtimeBoardClaim as held } from "./board-runtime-factories";
import { attachRuntimeSessions, type RuntimeSessionJoinInputs } from "../board/runtime-joins";
import type { RuntimeSession } from "../runtime/sessions";
import { flightRow, specFixture, workspaceView } from "./board-factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const alpha = specFixture("alpha");
const beta = specFixture("beta");
const plain = specFixture("plain");

type RuntimeBoardClaim = ReturnType<typeof held>;
type JoinInputs = RuntimeSessionJoinInputs<RuntimeBoardClaim>;

function inputs(sessions: readonly RuntimeSession[] = [], claims: readonly RuntimeBoardClaim[] = [], overrides: Partial<JoinInputs> = {}): JoinInputs {
  const facts: RuntimeAttributionInputs = {
    thisHost: "mbp", sessionDocs: [], joinedActivity: new Map(),
    snapshot: { sessions, coverage: [codexSource, claudeSource, otherCodexSource].map((source) => ({ source, state: "complete" })) },
    claims,
    nodes: new Map([alpha, beta, plain].map(({ node }) => [node.spec.name, node])),
    workspaces: [workspaceView("/repo", [alpha], { isMain: true }), workspaceView("/wt/alpha", [alpha]),
      workspaceView("/wt/both", [alpha, beta]), workspaceView("/repo/nested", [beta])],
    worktreePaths: ["/repo", "/repo/nested", "/wt/alpha", "/wt/both", "/wt/clean"],
  };
  const input = { ...facts, claimsByPhase: indexBoardClaims(claims), ...overrides };
  return { ...input, attribution: overrides.attribution ?? attributeRuntimeSessions(input, new Set(["alpha", "beta"])) };
}

test("exact qualified claimant beats newer workspace observations and retains original values", () => {
  const continuation = { ...claimant, id: "continued" };
  const active = runtimeSession(claimant, { continuation, parent: { ...claimant, id: "parent" }, attention: "input" });
  const collision = runtimeSession({ source: claudeSource, id: claimant.id }, { cwd: "/wt/alpha", changedAt: "2026-11-09T13:00:00Z" });
  const claim = held();
  const row = flightRow({ workspace: "/wt/alpha", holder: "original holder" });
  const [joined] = attachRuntimeSessions([row], inputs([collision, active], [claim]));
  expect(joined?.row).toBe(row);
  expect(joined?.claim).toBe(claim);
  expect(joined?.session).toEqual({ kind: "observed", observation: active });
  if (joined?.session.kind !== "observed") throw new Error("claimant not attached");
  expect(joined.session.observation).toBe(active);
  expect(joined.session.observation.continuation).toBe(continuation);
  expect(joined.session.observation.ref).toBe(claimant);
  expect(claim.document.record.extension).toEqual({ preserve: true });
  expect(row).not.toHaveProperty("session");
  expect(claim.claim).not.toHaveProperty("sessionId");
});

test.each([claudeSource, otherCodexSource])("equal native ID from $runtime/$key cannot fill an unknown claimant", (source) => {
  const collision = runtimeSession({ source, id: claimant.id }, { cwd: "/wt/alpha", name: "alpha execute 1" });
  const claim = held("unknown");
  const [joined] = attachRuntimeSessions([flightRow({ workspace: "/wt/alpha" })], inputs([collision], [claim]));
  expect(joined?.claim).toBe(claim);
  expect(joined?.session).toEqual({ kind: "unknown" });
});

test("remote claim wins even with an exact local ref, title, workspace and unavailable source", () => {
  const active = runtimeSession(claimant, { cwd: "/wt/alpha", name: "alpha execute 1" });
  const claim = held("remote");
  const input = inputs([active], [claim], { snapshot: { sessions: [active], coverage: [
    { source: otherCodexSource, state: "unavailable", reason: "offline" },
  ] } });
  const [joined] = attachRuntimeSessions([flightRow({ workspace: "/wt/alpha" })], input);
  expect(joined?.claim).toBe(claim);
  expect(joined?.session).toEqual({ kind: "remote" });
  expect(joined?.claim?.document).toBe(claim.document);
});

test("closed evidence survives an unrelated source outage; unknown and missing live claimant never borrow a neighbor", () => {
  const neighbor = runtimeSession({ ...claimant, id: "neighbor" }, { cwd: "/wt/alpha" });
  const claims = [held("closed"), held("unknown", { phase: "2" }), held("live", { phase: "3" })];
  const input = inputs([neighbor], claims, { snapshot: { sessions: [neighbor], coverage: [
    { source: codexSource, state: "complete" }, { source: otherCodexSource, state: "unavailable", reason: "offline" },
  ] } });
  const rows = ["1", "2", "3"].map((phase) => flightRow({ phase, workspace: "/wt/alpha" }));
  expect(attachRuntimeSessions(rows, input).map(({ session }) => session.kind)).toEqual(["closed", "unknown", "unknown"]);
});

test("parked claimant and continuation are separate attachment identities", () => {
  const continuation = { ...claimant, id: "continued" };
  const parked = runtimeSession(claimant, { continuation });
  const claims = [held(), held("unknown", { phase: "2", ref: continuation })];
  const joined = attachRuntimeSessions([flightRow(), flightRow({ phase: "2" })], inputs([parked], claims));
  expect(joined[0]?.session).toEqual({ kind: "observed", observation: parked });
  expect(joined[1]?.session).toEqual({ kind: "unknown" });
});

test("unclaimed fallback uses same-spec attribution and latest changedAt in the row's workspace", () => {
  const old = runtimeSession(claimant, { cwd: "/wt/alpha", changedAt: "2026-11-09T12:00:00Z" });
  const latest = runtimeSession({ ...claimant, id: "new" }, { cwd: "/wt/alpha/src", changedAt: "2026-11-09T06:00:00-07:00" });
  const otherSpec = runtimeSession({ ...claimant, id: "beta" }, { cwd: "/wt/alpha", name: "beta execute 1", changedAt: "2026-11-09T14:00:00Z" });
  const tied = runtimeSession({ ...claimant, id: "tie" }, { cwd: latest.cwd, changedAt: latest.changedAt });
  const sessions = Object.freeze([old, latest, otherSpec, tied]);
  const input = inputs(sessions);
  const before = JSON.stringify(input);
  const [joined] = attachRuntimeSessions([flightRow({ workspace: "/wt/alpha" })], input);
  expect(joined?.session).toEqual({ kind: "observed", observation: latest });
  expect(joined?.claim).toBeUndefined();
  expect(input.snapshot.sessions).toBe(sessions);
  expect(JSON.stringify(input)).toBe(before);
});

test("fallback respects deepest whole paths, clean registered trees and title/tree attribution", () => {
  const nested = runtimeSession(claimant, { cwd: "/repo/nested/src", name: "alpha execute 1" });
  const clean = runtimeSession({ ...claimant, id: "clean" }, { cwd: "/wt/clean/src", name: "alpha resume" });
  const prefix = runtimeSession({ ...claimant, id: "prefix" }, { cwd: "/wt/alpha-other", name: "alpha resume" });
  const rows = ["/repo", "/repo/nested", "/wt/clean", "/wt/alpha", undefined].map((workspace) => flightRow({ workspace }));
  const joined = attachRuntimeSessions(rows, inputs([nested, clean, prefix]));
  expect(joined.map(({ session }) => session)).toEqual([
    { kind: "unobserved" }, { kind: "observed", observation: nested }, { kind: "observed", observation: clean },
    { kind: "unobserved" }, { kind: "unobserved" },
  ]);
  expect(joined.map(({ row }) => row)).toEqual(rows);
});

test("a matching claimant outside every registered tree cannot attach", () => {
  const outside = runtimeSession(claimant, { cwd: "/repo-other", name: "alpha resume" });
  expect(attachRuntimeSessions([flightRow()], inputs([outside], [held()]))[0]?.session).toEqual({ kind: "unknown" });
});

test("non-focus claim/title, main-tree and ambiguous-tree sessions cannot become fallback", () => {
  const claimed = runtimeSession(claimant, { cwd: "/wt/alpha", name: "alpha execute 1" });
  const titled = runtimeSession({ ...claimant, id: "plain" }, { cwd: "/wt/alpha", name: "plain resume" });
  const main = runtimeSession({ ...claimant, id: "main" });
  const ambiguous = runtimeSession({ ...claimant, id: "both" }, { cwd: "/wt/both" });
  const rows = [flightRow({ workspace: "/wt/alpha" }), flightRow({ workspace: "/repo" }),
    flightRow({ workspace: "/wt/both" }), flightRow({ spec: "beta", workspace: "/wt/both" })];
  const joined = attachRuntimeSessions(rows, inputs([claimed, titled, main, ambiguous], [held("live", { spec: "plain" })]));
  expect(joined.map(({ session }) => session.kind)).toEqual(["unobserved", "unobserved", "unobserved", "unobserved"]);
});

test("filtering the supplied rows cannot turn an ambiguous attribution into a unique tree fallback", () => {
  const ambiguous = runtimeSession(claimant, { cwd: "/wt/both" });
  const [joined] = attachRuntimeSessions([flightRow({ workspace: "/wt/both" })], inputs([ambiguous]));
  expect(joined?.session).toEqual({ kind: "unobserved" });
});

test("consumer uses the supplied visible index with omitted terminal rows and last-visible precedence", () => {
  const claims = [held(), held("closed"), held("done"), held("gone"), held("done", { phase: "2" })];
  const input = inputs([], claims);
  const joined = attachRuntimeSessions([flightRow(), flightRow({ phase: "2" })], input);
  expect(joined[0]?.claim).toBe(input.claimsByPhase.get("alpha#1"));
  expect(joined[0]?.claim).toBe(claims[1]);
  expect(joined[0]?.session).toEqual({ kind: "closed" });
  expect(joined[1]?.claim).toBeUndefined();
  expect(joined[1]?.session).toEqual({ kind: "unobserved" });
});

test("unknown coverage preserves healthy fallback and marks only unmatched rows unknown", () => {
  const active = runtimeSession(claimant, { cwd: "/wt/alpha" });
  const coverage = [{ source: codexSource, state: "complete" } as const,
    { source: otherCodexSource, state: "unavailable", reason: "offline" } as const];
  const input = inputs([active], [], { snapshot: { sessions: [active], coverage } });
  const joined = attachRuntimeSessions([flightRow({ workspace: "/wt/alpha" }), flightRow({ phase: "2" })], input);
  expect(joined[0]?.session).toEqual({ kind: "observed", observation: active });
  expect(joined[1]?.session).toEqual({ kind: "unknown" });
  expect(input.snapshot.coverage).toBe(coverage);
  expect(attachRuntimeSessions([flightRow()], inputs([], [], { snapshot: { sessions: [], coverage: [] } }))[0]?.session.kind).toBe("unknown");
  expect(attachRuntimeSessions([flightRow()], inputs([], [], { snapshot: { sessions: [], coverage: [
    { source: codexSource, state: "verified-absent" },
  ] } }))[0]?.session.kind).toBe("unobserved");
});

test("spec-only, phase and PR targets remain distinct and row ordering is preserved", () => {
  const active = runtimeSession();
  const claims = [held("live", { phase: "pr-B" }), held("remote", { spec: "alpha-1" })];
  const rows = [flightRow({ phase: undefined }), flightRow({ phase: "pr-B" }), flightRow({ spec: "alpha-1" })];
  const joined = attachRuntimeSessions(rows, inputs([active], claims));
  expect(joined.map(({ row }) => row)).toEqual(rows);
  expect(joined.map(({ claim }) => claim)).toEqual([undefined, claims[0], claims[1]]);
  expect(joined.map(({ session }) => session.kind)).toEqual(["unobserved", "observed", "remote"]);
});
