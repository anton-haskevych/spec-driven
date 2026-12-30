import { expect, test } from "bun:test";
import { attachRuntimePrs, type RuntimePrInputs } from "../board/runtime-prs";
import { runtimeFlightRows, type RuntimeFlightRow } from "../board/runtime-flight";
import { attributeRuntimeSessions } from "../board/runtime-attribution";
import { indexBoardClaims } from "../board/claim-index";
import { runtimeBoardClaim as held } from "./board-runtime-factories";
import type { RuntimeSession } from "../runtime/sessions";
import { summarizeChecks } from "../pr/checks/checks";
import { flightRow, prRow, specFixture, workspaceView } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { check, rules } from "./pr-factories";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

type RuntimeBoardClaim = ReturnType<typeof held>;

function inputs(claims: readonly RuntimeBoardClaim[] = [], overrides: Partial<RuntimePrInputs> = {}): RuntimePrInputs {
  return { claims, prs: { ok: true, value: [] }, workspaces: [{ path: "/repo", branch: "feature" }], prLinks: new Map(), ...overrides };
}

function flightPlan(claims: readonly RuntimeBoardClaim[] = [], sessions: readonly RuntimeSession[] = []) {
  const alpha = specFixture("alpha", { phases: [phaseState({ edges: phaseEdges({ pr: "A" }) })] });
  const beta = specFixture("beta");
  const facts = {
    thisHost: "mbp", sessionDocs: [], joinedActivity: new Map(), claims, claimsByPhase: indexBoardClaims(claims),
    snapshot: { sessions, coverage: [{ source: codexSource, state: "complete" as const },
      { source: otherCodexSource, state: "unavailable" as const, reason: "offline" }] },
    nodes: new Map([alpha, beta].map(({ node }) => [node.spec.name, node])),
    workspaces: [workspaceView("/repo", [alpha, beta], { branch: "feature" })], worktreePaths: ["/repo"],
  };
  const attribution = attributeRuntimeSessions(facts, new Set(["alpha", "beta"]));
  return { facts, attribution, rows: runtimeFlightRows(new Map([["alpha#1", { tickedIn: ["/repo"], wipIn: [] }]]), { ...facts, attribution }) };
}

function target(overrides: Partial<RuntimeFlightRow["row"]> = {}): RuntimeFlightRow {
  return { row: flightRow({ workspace: "/repo", ...overrides }), claim: undefined, session: { kind: "unknown" } };
}

const green = summarizeChecks([check({ bucket: "pass" })], rules());

test.each([claudeSource, otherCodexSource])("PR attachment preserves qualified parked claimant evidence across equal IDs from $runtime/$key", (source) => {
  const continuation = { ...claimant, id: "continued" };
  const observation = runtimeSession(claimant, { continuation, attention: "input" });
  const claim = held("live");
  const plan = flightPlan([claim], [runtimeSession({ source, id: claimant.id }), observation]);
  const before = JSON.stringify(plan);
  const [joined] = attachRuntimePrs(plan.rows, inputs(plan.facts.claims, { prs: { ok: true, value: [prRow({ branch: "feature", checks: green })] } }));
  expect(joined?.row).toMatchObject({ spec: "alpha", phase: "1", prGroup: "A", pr: { number: 1, listed: true }, next: "merge" });
  expect(joined?.claim).toBe(claim);
  expect(joined?.session).toBe(plan.rows[0]?.session);
  if (joined?.session.kind !== "observed") throw new Error("qualified observation lost");
  expect(joined.session.observation).toBe(observation);
  expect(joined.session.observation.continuation).toBe(continuation);
  expect(joined.row).not.toHaveProperty("session");
  expect(joined.claim?.claim).not.toHaveProperty("sessionId");
  expect(JSON.stringify(plan)).toBe(before);
});

test("selected workspace branch beats links; remote-only targets use linked fallback without local ownership", () => {
  const remote = held("remote", { phase: "pr-A" });
  const plan = flightPlan([remote], [runtimeSession()]);
  const joined = attachRuntimePrs(plan.rows, inputs(plan.facts.claims, { prs: { ok: true, value: [
    prRow({ number: 10, branch: "feature", state: "MERGED" }), prRow({ number: 9, branch: "feature" }), prRow({ number: 12, branch: "linked" }),
  ] }, prLinks: new Map([["alpha", [12]]]) }));
  expect(joined.map(({ row }) => row.pr)).toEqual([
    { number: 9, listed: true, babysitting: true }, { number: 12, listed: true, babysitting: true },
  ]);
  expect(joined[1]?.row).toMatchObject({ phase: "pr-A", workspace: "", next: "babysitting" });
  expect(joined[1]?.row.target).toBeUndefined();
  expect(joined[1]?.claim).toBe(remote);
  expect(joined[1]?.session).toEqual({ kind: "remote" });
});

test.each(["live", "remote", "unknown"] as const)("undisplayed qualified PR claims protect babysitting: %s", (status) => {
  const claim = held(status, { phase: "pr-A" });
  const plan = flightPlan([claim]);
  const displayed = plan.rows.filter(({ row }) => row.phase === "1");
  const [joined] = attachRuntimePrs(displayed, inputs(plan.facts.claims, { prs: { ok: true, value: [prRow({ branch: "feature", checks: green })] } }));
  expect(joined?.row).toMatchObject({ next: "babysitting", pr: { babysitting: true } });
  expect(joined?.session).toBe(displayed[0]?.session);
  expect(joined?.claim).toBeUndefined();
});

test.each(["closed", "done", "gone"] as const)("terminal qualified claims leave PR advice unchanged: %s", (status) => {
  const row = target({ prGroup: "A" });
  const [joined] = attachRuntimePrs([row], inputs([held(status, { phase: "pr-A" }), held("live", { spec: "beta", phase: "pr-A" }),
    held("unknown", { phase: "pr-B" })], { prs: { ok: true, value: [prRow({ branch: "feature", checks: green })] } }));
  expect(joined?.row.next).toBe("merge");
  expect(joined?.row.pr).not.toHaveProperty("babysitting");
});

test("closed and unknown phase evidence cannot be upgraded by healthy PR evidence", () => {
  const claims = [held("closed"), held("unknown", { phase: "2" })];
  const plan = flightPlan(claims, [runtimeSession({ source: claudeSource, id: claimant.id })]);
  const joined = attachRuntimePrs(plan.rows, inputs(claims, { prs: { ok: true, value: [prRow({ branch: "feature", checks: green })] } }));
  expect(joined.map(({ session }) => session)).toEqual([{ kind: "closed" }, { kind: "unknown" }]);
  for (const [index, flight] of plan.rows.entries()) {
    expect(joined[index]?.session).toBe(flight.session);
    expect(joined[index]?.claim).toBe(flight.claim);
  }
});

test("caller attribution stays ambiguous after display filtering and PR attachment", () => {
  const observation = runtimeSession();
  const plan = flightPlan([], [observation]);
  const before = JSON.stringify(plan.attribution);
  const [joined] = attachRuntimePrs(plan.rows, inputs([], { prs: { ok: true, value: [prRow({ branch: "feature" })] } }));
  expect(plan.attribution.unattributed[0]).toBe(observation);
  expect(joined?.session).toBe(plan.rows[0]?.session);
  expect(joined?.session).toEqual({ kind: "unknown" });
  expect(JSON.stringify(plan.attribution)).toBe(before);
});

test("skipped, failed, missing-link and absent PR evidence preserve qualified wrappers and next semantics", () => {
  const row = target({ next: "ticked on branch, not merged" });
  expect(attachRuntimePrs([row], inputs([], { prs: "local" }))[0]).toBe(row);
  const [failed] = attachRuntimePrs([row], inputs([], { prs: { ok: false, reason: "offline" } }));
  expect(failed?.row).toEqual({ ...row.row, pr: "unknown" });
  expect(failed?.session).toBe(row.session);
  expect(attachRuntimePrs([row], inputs([], { prLinks: new Map([["alpha", [3, 8]]]) }))[0]?.row.pr).toEqual({ number: 8, listed: false });
  expect(attachRuntimePrs([row], inputs())[0]?.row).toEqual(row.row);
  expect(row.row).not.toHaveProperty("pr");
});

test.each([
  { review: "changes-requested" as const, next: "changes requested" },
  { review: "approved" as const, next: "approved" },
  { review: "review-required" as const, next: "awaiting review" },
])("qualified held PR advice shares review precedence: $next", ({ review, next }) => {
  const [joined] = attachRuntimePrs([target()], inputs([], { prs: { ok: true, value: [
    prRow({ branch: "feature", labels: ["hold-for-review"], review, checks: green }),
  ] } }));
  expect(joined?.row.next).toBe(next);
});

test("terminal PRs and failed or cancelled checks keep their existing display policy", () => {
  const row = target({ prGroup: "A" });
  for (const state of ["CLOSED", "MERGED"] as const) {
    const [joined] = attachRuntimePrs([row], inputs([held("remote", { phase: "pr-A" })], {
      prs: { ok: true, value: [prRow({ branch: "feature", state })] },
    }));
    expect(joined?.row.next).toBe("executing");
    expect(joined?.row.pr).toEqual({ number: 1, listed: true, state: state === "CLOSED" ? "closed" : "merged" });
  }
  for (const bucket of ["fail", "cancel"] as const) {
    const [joined] = attachRuntimePrs([row], inputs([], { prs: { ok: true, value: [
      prRow({ branch: "feature", checks: summarizeChecks([check({ bucket })], rules()) }),
    ] } }));
    expect(joined?.row).toMatchObject({ next: "fix CI", pr: { failing: 1 } });
  }
});
