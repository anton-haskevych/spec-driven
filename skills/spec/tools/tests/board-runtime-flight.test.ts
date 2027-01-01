import { expect, test } from "bun:test";
import { specPrs } from "../plan/spec-prs";
import { runtimeFlightRows, type RuntimeFlightInputs } from "../board/runtime-flight";
import { indexBoardClaims } from "../board/claim-index";
import { attributeRuntimeSessions } from "../board/runtime-attribution";
import { runtimeBoardClaim as held } from "./board-runtime-factories";
import type { RuntimeSession } from "../runtime/sessions";
import { joinedActivity } from "../board/joined-activity";
import { phaseDoc, prDoc, specDoc, task } from "./record-factories";
import { specFixture, workspaceView } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const alpha = specFixture("alpha");
const beta = specFixture("beta");

type RuntimeBoardClaim = ReturnType<typeof held>;

function inputs(sessions: readonly RuntimeSession[] = [], claims: readonly RuntimeBoardClaim[] = [], overrides: Partial<RuntimeFlightInputs<RuntimeBoardClaim>> = {}): RuntimeFlightInputs<RuntimeBoardClaim> {
  const facts = {
    thisHost: "mbp", sessionDocs: [], joinedActivity: new Map(),
    snapshot: { sessions, coverage: [codexSource, claudeSource, otherCodexSource].map((source) => ({ source, state: "complete" as const })) },
    claims, claimsByPhase: indexBoardClaims(claims),
    nodes: new Map([alpha, beta].map(({ node }) => [node.spec.name, node])),
    workspaces: [workspaceView("/repo", [alpha], { isMain: true }), workspaceView("/wt/both", [alpha, beta])],
    worktreePaths: ["/repo", "/wt/both"],
  };
  return { ...facts, attribution: attributeRuntimeSessions(facts, new Set(["alpha", "beta"])), ...overrides };
}

test("qualified flight rows retain source-qualified claimant, parked identity and document evidence", () => {
  const continuation = { ...claimant, id: "continued" };
  const active = runtimeSession(claimant, { continuation, attention: "input" });
  const claim = held("live", { sessionName: "alpha execute 1" });
  const input = inputs([runtimeSession({ source: claudeSource, id: claimant.id }), active], [claim]);
  const before = JSON.stringify(input);
  const [joined] = runtimeFlightRows(new Map(), input);
  expect(joined?.row).toEqual({ spec: "alpha", phase: "1", workspace: "/repo", holder: "alpha execute 1", target: { workspace: "/repo" }, next: "executing" });
  expect(joined?.claim).toBe(claim);
  expect(joined?.claim?.document).toBe(claim.document);
  expect(joined?.session).toEqual({ kind: "observed", observation: active });
  if (joined?.session.kind !== "observed") throw new Error("claimant missing");
  expect(joined.session.observation).toBe(active);
  expect(joined.session.observation.continuation).toBe(continuation);
  expect(joined.row).not.toHaveProperty("session");
  expect(joined.row).not.toHaveProperty("pr");
  expect(joined.claim?.claim).not.toHaveProperty("sessionId");
  expect(JSON.stringify(input)).toBe(before);
});

test.each([claudeSource, otherCodexSource])("equal IDs from $runtime/$key cannot satisfy qualified flight ownership", (source) => {
  const claim = held("unknown");
  const [joined] = runtimeFlightRows(new Map(), inputs([runtimeSession({ source, id: claimant.id }, { name: "alpha execute 1" })], [claim]));
  expect(joined?.claim).toBe(claim);
  expect(joined?.session).toEqual({ kind: "unknown" });
  expect(joined?.row.holder).toBe("session same");
});

test("remote evidence wins over equal local refs while branch ticks retain their display target and PR group", () => {
  const claims = [held("remote", { sessionName: "remote work" }), held("remote", { phase: "pr-C" })];
  const input = inputs([runtimeSession()], claims, {
    workspaces: [workspaceView("/repo", [specFixture("alpha", { phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "B" }) })] })])],
  });
  const rows = runtimeFlightRows(new Map([["alpha#1", { tickedIn: ["/repo", "/other"], wipIn: [] }]]), input);
  expect(rows[0]?.row).toMatchObject({ workspace: "/repo", target: { workspace: "/repo" }, alsoIn: ["/other"], prGroup: "B", holder: "Anton@desktop (remote work)", next: "ticked on branch, not merged" });
  expect(rows[0]?.session).toEqual({ kind: "remote" });
  expect(rows[1]?.row).toEqual({ spec: "alpha", phase: "pr-C", workspace: "", prGroup: "C", holder: "Anton@desktop", next: "executing" });
  expect(rows[1]?.session).toEqual({ kind: "remote" });
});

test("constructor consumes visible claim index, omits terminal-only rows and retains closed/unknown uncertainty", () => {
  const closed = held("closed");
  const unknown = held("unknown", { phase: "2" });
  const claims = [held(), closed, held("done"), held("gone"), unknown, held("done", { phase: "3" })];
  const neighbor = runtimeSession({ ...claimant, id: "neighbor" }, { name: "alpha resume" });
  const rows = runtimeFlightRows(new Map(), inputs([neighbor], claims));
  expect(rows.map(({ row, session }) => [row.phase, session.kind])).toEqual([["1", "closed"], ["2", "unknown"]]);
  expect(rows[0]?.claim).toBe(closed);
  expect(rows[1]?.claim).toBe(unknown);
});

test("caller attribution stays ambiguous when only one spec has flight activity", () => {
  const ambiguous = runtimeSession(claimant, { cwd: "/wt/both" });
  const input = inputs([ambiguous]);
  const [joined] = runtimeFlightRows(new Map([["alpha#1", { tickedIn: [], wipIn: ["/wt/both"] }]]), input);
  expect(input.attribution.unattributed[0]).toBe(ambiguous);
  expect(joined?.session).toEqual({ kind: "unobserved" });
});

test("partial source failure retains healthy attributed flight observations and unmatched uncertainty", () => {
  const active = runtimeSession(claimant, { name: "alpha execute 1" });
  const input = inputs([active], [], { snapshot: { sessions: [active], coverage: [
    { source: codexSource, state: "complete" }, { source: otherCodexSource, state: "unavailable", reason: "offline" },
  ] } });
  const activity = new Map([["alpha#1", { tickedIn: [], wipIn: ["/repo"] }], ["beta#1", { tickedIn: [], wipIn: ["/repo"] }]]);
  const rows = runtimeFlightRows(activity, input);
  expect(rows[0]?.session).toEqual({ kind: "observed", observation: active });
  expect(rows[1]?.session).toEqual({ kind: "unknown" });
});

test("a joined spec with every task done remains in flight through PR opening and drops out on merge", () => {
  const phase = phaseDoc({ pr: "B", tasks: [task({ done: true, evidence: "1234567 on origin/feature" })] });
  const plan = { spec: specDoc({ name: "alpha" }), phases: [phase] };
  const complete = specFixture("alpha", { phases: [phaseState({ id: "1", done: true })], meta: { owner: "Anton" } });
  const input = inputs([], [], { nodes: new Map([["alpha", complete.node]]) });
  const rows = (doc: ReturnType<typeof prDoc>) =>
    runtimeFlightRows(joinedActivity([plan], [{ branch: "feature", path: "/repo" }], () => specPrs([doc])), input);
  const pending = prDoc({ group: "B", branch: "feature" });
  const open = prDoc({ ...pending, state: "green", number: 12 });
  const target = { spec: "alpha", phase: "1", owner: "Anton", workspace: "/repo", prGroup: "B" };
  expect(rows(pending)[0]?.row).toMatchObject({ ...target, next: "built, PR not opened" });
  expect(rows(open)[0]?.row).toMatchObject({ ...target, next: "ticked on branch, not merged" });
  expect(rows({ ...open, state: "merged" })).toEqual([]);
});
