import { expect, test } from "bun:test";
import { attributeRuntimeSessions, type RuntimeAttributionInputs } from "../board/runtime-attribution";
import type { RuntimeSession } from "../runtime/sessions";
import { runtimeBoardClaim as held } from "./board-runtime-factories";
import { sessionDoc } from "./record-factories";
import { specFixture, workspaceView } from "./board-factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const alpha = specFixture("alpha");
const beta = specFixture("beta");
const plain = specFixture("plain");
const focus = new Set(["alpha", "beta"]);

function inputs(sessions: readonly RuntimeSession[], overrides: Partial<RuntimeAttributionInputs> = {}): RuntimeAttributionInputs {
  return {
    thisHost: "mbp", sessionDocs: [], joinedActivity: new Map(),
    snapshot: { sessions, coverage: [{ source: codexSource, state: "complete" }] }, claims: [],
    nodes: new Map([alpha, beta, plain].map(({ node }) => [node.spec.name, node])),
    workspaces: [workspaceView("/repo", [alpha], { isMain: true }), workspaceView("/wt/a", [alpha]),
      workspaceView("/wt/ab", [alpha, beta]), workspaceView("/repo/nested", [beta])],
    worktreePaths: ["/repo", "/repo/nested", "/wt/a", "/wt/ab", "/wt/clean"], ...overrides,
  };
}

test("equal native IDs across runtimes and same-runtime sources attribute only by full ref", () => {
  const codex = runtimeSession();
  const claude = runtimeSession({ source: claudeSource, id: claimant.id });
  const other = runtimeSession({ source: otherCodexSource, id: claimant.id });
  const claims = [held("live", { ref: claude.ref }), held("live", { ref: other.ref, spec: "plain" }),
    held("live", { ref: { source: { ...codexSource }, id: claimant.id }, spec: "beta" })];
  const result = attributeRuntimeSessions(inputs([codex, claude, other], { claims }), focus);
  expect(result.bySpec.get("alpha")).toEqual([claude]);
  expect(result.bySpec.get("beta")).toEqual([codex]);
  expect(result.unattributed).toEqual([other]);
  expect(result.bySpec.get("beta")?.[0]).toBe(codex);
});

test.each(["live", "unknown", "closed", "gone", "done"] as const)("local %s claim preserves precedence over title and tree", (status) => {
  const session = runtimeSession(claimant, { cwd: "/wt/a", name: "alpha execute 2" });
  const result = attributeRuntimeSessions(inputs([session], { claims: [held(status, { spec: "beta" })] }), focus);
  expect(result.bySpec.get("beta")).toEqual([session]);
  expect(result.bySpec.has("alpha")).toBe(false);
});

test("a non-focus local claim blocks focus title/tree fallback", () => {
  const session = runtimeSession(claimant, { cwd: "/wt/a", name: "beta resume" });
  const result = attributeRuntimeSessions(inputs([session], { claims: [held("live", { spec: "plain" })] }), focus);
  expect(result.bySpec.size).toBe(0);
  expect(result.unattributed).toEqual([session]);
});

test("remote claims with exact equal refs never establish local identity", () => {
  const titled = runtimeSession(claimant, { cwd: "/wt/a", name: "beta resume" });
  const tree = runtimeSession(claimant, { cwd: "/wt/a" });
  const main = runtimeSession();
  const result = attributeRuntimeSessions(inputs([titled, tree, main], { claims: [held("remote", { spec: "plain" })] }), focus);
  expect(result.bySpec.get("beta")).toEqual([titled]);
  expect(result.bySpec.get("alpha")).toEqual([tree]);
  expect(result.unattributed).toEqual([main]);
});

test("parked identity and continuation keep separate claim attribution", () => {
  const continuation = { ...claimant, id: "continued" };
  const parked = runtimeSession(claimant, { continuation });
  const resumed = runtimeSession(continuation);
  const claims = [held("live", { ref: continuation, spec: "beta" }), held()];
  const result = attributeRuntimeSessions(inputs([parked, resumed], { claims }), focus);
  expect(result.bySpec.get("alpha")?.[0]).toBe(parked);
  expect(result.bySpec.get("beta")?.[0]).toBe(resumed);
  const onlyContinuation = attributeRuntimeSessions(inputs([parked], { claims: claims.slice(0, 1) }), focus);
  expect(onlyContinuation.bySpec.size).toBe(0);
  expect(onlyContinuation.unattributed[0]).toBe(parked);
});

test("all registered paths scope before claim/title rules, including clean and nested trees", () => {
  const outside = runtimeSession(claimant, { cwd: "/repo-other", name: "alpha execute 1" });
  const clean = runtimeSession({ ...claimant, id: "clean" }, { cwd: "/wt/clean/src" });
  const nested = runtimeSession({ ...claimant, id: "nested" }, { cwd: "/repo/nested/src" });
  const ambiguous = runtimeSession({ ...claimant, id: "ambiguous" }, { cwd: "/wt/ab" });
  const main = runtimeSession({ ...claimant, id: "main" });
  const result = attributeRuntimeSessions(inputs([outside, clean, nested, ambiguous, main], { claims: [held()] }), focus);
  expect(result.bySpec.get("beta")).toEqual([nested]);
  expect(result.bySpec.has("alpha")).toBe(false);
  expect(result.unattributed).toEqual([clean, ambiguous, main]);
});

test("known launch titles outrank trees; unknown and free text titles fall through", () => {
  const titled = runtimeSession(claimant, { cwd: "/wt/a", name: "beta execute 2" });
  const unknown = runtimeSession({ ...claimant, id: "unknown" }, { cwd: "/wt/a/src", name: "ghost resume" });
  const free = runtimeSession({ ...claimant, id: "free" }, { cwd: "/wt/a", name: "fixing tests" });
  const result = attributeRuntimeSessions(inputs([titled, unknown, free]), focus);
  expect(result.bySpec.get("beta")).toEqual([titled]);
  expect(result.bySpec.get("alpha")).toEqual([unknown, free]);
});

test("unavailable source coverage preserves healthy observations, raw documents and session objects", () => {
  const session = runtimeSession(claimant, { continuation: { ...claimant, id: "continued" }, attention: "input" });
  const claim = held();
  const input = inputs([session], { claims: [claim], snapshot: { sessions: [session], coverage: [
    { source: codexSource, state: "complete" }, { source: otherCodexSource, state: "unavailable", reason: "offline" },
  ] } });
  const original = JSON.stringify(input);
  const result = attributeRuntimeSessions(input, focus);
  expect(result.bySpec.get("alpha")?.[0]).toBe(session);
  expect(result.bySpec.get("alpha")?.[0]?.continuation).toBe(session.continuation);
  expect(input.claims[0]).toBe(claim);
  expect(JSON.stringify(input)).toBe(original);
  expect(input.snapshot.coverage[1]).toEqual({ source: otherCodexSource, state: "unavailable", reason: "offline" });
});

test("only this machine's matching source and ID can register a spec ahead of title and tree", () => {
  const session = runtimeSession(claimant, { cwd: "/wt/a", name: "alpha execute 1" });
  const sessionDocs = [
    sessionDoc({ ref: { ...claimant, source: claudeSource }, spec: "plain" }),
    sessionDoc({ ref: { ...claimant, source: otherCodexSource }, spec: "plain" }),
    sessionDoc({ ref: claimant, host: "elsewhere", spec: "plain" }),
    sessionDoc({ ref: claimant, host: "MBP", spec: "beta", mode: "review" }),
  ];
  const registered = inputs([session], { sessionDocs });
  expect(attributeRuntimeSessions(registered, focus).bySpec.get("beta")).toEqual([session]);
  expect(attributeRuntimeSessions({ ...registered, claims: [held()] }, focus).bySpec.get("alpha")).toEqual([session]);
});

test("a non-focus registration blocks title and tree fallback without granting a claim", () => {
  const session = runtimeSession(claimant, { cwd: "/wt/a", name: "alpha execute 1" });
  const facts = inputs([session], { sessionDocs: [sessionDoc({ ref: claimant, spec: "plain" })] });
  expect(attributeRuntimeSessions(facts, focus).unattributed).toEqual([session]);
  expect(facts.claims).toEqual([]);
});

test("joined task and built evidence count once per spec alongside file-backed tree changes", () => {
  const joined = runtimeSession(claimant, { cwd: "/wt/j" });
  const mixed = runtimeSession({ ...claimant, id: "mixed" }, { cwd: "/wt/a" });
  const main = runtimeSession({ ...claimant, id: "main" });
  const facts = inputs([joined, mixed, main], {
    worktreePaths: ["/repo", "/wt/a", "/wt/j"],
    workspaces: [workspaceView("/repo", [], { isMain: true }), workspaceView("/wt/a", [alpha]), workspaceView("/wt/j", [])],
    joinedActivity: new Map([
      ["beta#1", { wipIn: ["/wt/j", "/repo"], tickedIn: [] }],
      ["beta#2", { wipIn: [], tickedIn: ["/wt/j", "/wt/a"], built: { prGroup: "B", prNotOpened: true } }],
    ]),
  });
  const result = attributeRuntimeSessions(facts, focus);
  expect(result.bySpec.get("beta")).toEqual([joined]);
  expect(result.unattributed).toEqual([mixed, main]);
});
