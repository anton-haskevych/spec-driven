import { expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import type { FlightRow } from "../board/model";
import { interactiveTarget, type LaunchEvidence } from "../launch/interactive";
import { planInteractivePr, type InteractivePrEvidence, type PrContinuation } from "../launch/interactive-pr";
import { prBranch } from "../plan/docs/pr-doc";
import { summarizeChecks } from "../pr/checks/checks";
import { specLayout } from "../pr/groups";
import type { SourceRef } from "../runtime/sessions";
import { baseRef, boardInputs, NOW, prRow, specFixture, workspaceView } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { check, prView } from "./pr-factories";
import { runtimeSession } from "./runtime-claim-factories";

const claude = { runtime: "claude", key: "main" } as const;
const codex = { runtime: "codex", key: "main" } as const;
const path = "/trees/alpha-pr-a";
const branch = prBranch("alpha", "A");
const head = "b".repeat(40);
const base = { branch: "main", head: "a".repeat(40), url: "/origin" };
const choice: PrContinuation = { spec: "alpha", group: "A", number: 12, head, cwd: path, owner: "Anton" };

function installation(source: SourceRef): LaunchEvidence["installation"] {
  const root = "/plugins/" + source.runtime;
  return { source, root, skill: root + "/skills/spec/SKILL.md", version: "1", revision: "sha256:" + "c".repeat(64) };
}

function spec(done: boolean, group = "A", ids = ["1", "2"]) {
  const phases = ids.map((id) => phaseState({ id, done, pointer: "phases/" + id + ".md", edges: phaseEdges({ pr: group }) }));
  return specFixture("alpha", { phases, meta: { owner: "Anton" } });
}

function evidence(source: SourceRef = codex, selected = source, checks = [check({ bucket: "fail" })],
  external?: string[]): InteractivePrEvidence {
  const published = spec(false);
  const checkout = spec(true);
  const inputs = boardInputs([published], {
    base: baseRef({ sha: base.head }),
    workspaces: [workspaceView(path, [checkout], { branch })],
    prs: { ok: true, value: [prRow({ number: 12, branch, headRefOid: head,
      checks: external && summarizeChecks(checks, external) })] },
    sessions: { ok: true, value: [] },
  });
  return {
    session: { source, id: "caller" }, installations: [installation(codex), installation(claude)],
    targets: [{ path, branch, base: { ...base }, head }],
    node: published.node, board: buildBoard(inputs, NOW, "Anton H"),
    launch: {
      installation: installation(selected), published: specLayout(published.state), checkout: specLayout(checkout.state),
      placement: { kind: "found", path, branch }, clean: true,
      worktrees: [{ path, branch, head, detached: false, locked: false, prunable: false, isMain: false }],
      snapshot: { sessions: [], coverage: [claude, codex].map((source) => ({ source, state: "complete" })) },
    },
    pr: {
      ...prView({ number: 12, headRefName: branch, headRefOid: head, checks }),
      checksHead: head, external,
      origin: base.url, crossRepository: false, baseRefOid: base.head, labels: [], review: "none", deployment: "clear",
    },
  };
}

test("equal green summaries cannot stand in for checks on this exact head", () => {
  const current = evidence(codex, codex, [check()], []);
  expect(planInteractivePr(choice, current).ok).toBeTrue();
  current.pr.checksHead = base.head;
  expect(planInteractivePr(choice, current).ok).toBeFalse();
  delete current.pr.checksHead;
  expect(planInteractivePr(choice, current).ok).toBeFalse();
});

test("stale counts or verdict prevent launch", () => {
  for (const checks of [[check({ bucket: "fail" })], [check(), check({ name: "extra" })]]) {
    const current = evidence(codex, codex, [check()], []);
    current.pr.checks = checks;
    expect(planInteractivePr(choice, current).ok).toBeFalse();
  }
});

test("every completed phase must have one matching flight", () => {
  const current = evidence();
  current.board.lanes.inFlight.pop();
  expect(planInteractivePr(choice, current).ok).toBeFalse();
});

test("fresh red and excluded failures remain eligible with the configured policy", () => {
  const failed = check({ name: "external", bucket: "fail" });
  for (const external of [[], ["ext*"]]) {
    const current = evidence(codex, codex, [check(), failed], external);
    expect(planInteractivePr(choice, current).ok).toBeTrue();
    delete current.pr.external;
    expect(planInteractivePr(choice, current).ok).toBeTrue();
  }
});

test("both hosts inherit or explicitly switch for one existing PR, retaining a detached plan even with failing CI", () => {
  for (const source of [claude, codex]) for (const selected of [claude, codex]) {
    const current = evidence(source, selected);
    const result = planInteractivePr({ ...choice, host: selected === source ? undefined : selected.runtime }, current);
    if (!result.ok) throw Error(result.reason);
    const { root, revision } = installation(selected);
    current.targets[0]!.base.head = "changed";
    expect(result.value).toEqual({
      prNumber: 12, assignment: { path, branch, base, head },
      request: { args: ["babysit", "alpha", "A"], source: selected, root, revision, cwd: path, commit: head },
    });
  }
});

test("requested or configured hold is preserved, and spec ship overrides project ship", () => {
  for (const mode of ["requested", "project", "spec", "override"]) {
    const current = evidence();
    current.projectShip = mode === "spec" ? "auto" : "hold-for-review";
    if (mode === "spec" || mode === "requested") current.node.meta.ship = mode === "spec" ? "hold-for-review" : "auto";
    if (mode === "override") current.node.meta.ship = "auto";
    const result = planInteractivePr({ ...choice, hold: mode === "requested" }, current);
    if (!result.ok) throw Error(result.reason);
    expect(result.value.request.args).toEqual(["babysit", "alpha", "A", ...(mode === "override" ? [] : ["hold"])]);
  }
});

test("a babysit target requires the exact verified request and never becomes phase work", () => {
  for (const hold of [false, true]) {
    const current = evidence();
    const plan = planInteractivePr({ ...choice, hold }, current);
    if (!plan.ok) throw Error(plan.reason);
    const { request } = plan.value;
    const launch = { ...current.launch, babysit: plan.value };
    expect(interactiveTarget(request, current.launch).ok).toBeFalse();
    expect(interactiveTarget(request, launch)).toMatchObject({ ok: true, value: {
      mode: "babysit", group: choice.group, commit: choice.head, prNumber: choice.number, hold,
    } });
    for (const args of [["execute", "alpha", "1"], ["resume", "alpha", "1"],
      ["babysit", "alpha", "A", ...(hold ? [] : ["hold"])], ["babysit", "alpha", "a"], [...request.args, "--bg"]])
      expect(interactiveTarget({ ...request, args }, launch).ok).toBeFalse();
  }
});

test("review evidence must agree on this head, and cannot clear a label or an explicit hold", () => {
  const current = evidence();
  current.node.meta.ship = "hold-for-review";
  current.pr.review = "approved";
  current.pr.reviewedHead = head;
  expect(planInteractivePr(choice, current).ok).toBeFalse();
  for (const row of current.board.lanes.inFlight) row.pr = { listed: true, number: 12, review: "approved" };
  for (const hold of [false, true]) {
    const plan = planInteractivePr({ ...choice, hold }, current);
    if (!plan.ok) throw Error(plan.reason);
    expect(plan.value.request.args.includes("hold")).toBe(hold);
  }
  current.pr.reviewedHead = base.head;
  expect(planInteractivePr(choice, current).ok).toBeFalse();
  current.pr.reviewedHead = head;
  current.pr.labels = ["hold-for-review"];
  expect(planInteractivePr(choice, current).ok).toBeFalse();
});

test("a linked board number cannot substitute for a same-origin open PR on the exact base and HEAD", () => {
  const changes: Partial<InteractivePrEvidence["pr"]>[] = [
    { number: 13 }, { headRefName: "feat/other" }, { headRefOid: base.head }, { baseRefName: "other" },
    { baseRefOid: head }, { origin: "/elsewhere" }, { crossRepository: true }, { state: "CLOSED" }, { state: "MERGED" },
    { isDraft: true }, { deployment: "held" }, { deployment: "unknown" }, { review: "changes-requested" },
    { review: "review-required" }, { review: "unknown" }, { review: "approved", labels: ["Hold-For-Review"] },
  ];
  for (const change of changes) {
    const current = evidence();
    Object.assign(current.pr, change);
    expect(planInteractivePr(choice, current).ok).toBeFalse();
  }
  for (const change of [{ group: "a" }, { group: "hold" }, { spec: "other" }, { owner: undefined }, { host: "other" },
    { cwd: "/elsewhere" }, { number: 13 }, { head: head.slice(0, 10) }, { head: base.head }]) {
    expect(planInteractivePr({ ...choice, ...change }, evidence()).ok).toBeFalse();
  }
});

test("regrouped, case-ambiguous, unfinished or spec-branch lanes cannot stand in for the requested PR", () => {
  for (const side of ["published", "checkout"] as const) {
    for (const state of [spec(true, "B"), spec(true, "A", ["2"]), spec(true, "A", ["1a", "1A"])]) {
      const current = evidence();
      current.launch[side] = specLayout(state.state);
      expect(planInteractivePr(choice, current).ok).toBeFalse();
    }
    const current = evidence();
    current.launch[side].groups.set("a", current.launch[side].groups.get("A")!);
    expect(planInteractivePr(choice, current).ok).toBeFalse();
  }
  const current = evidence();
  current.launch.checkout = specLayout(spec(false).state);
  expect(planInteractivePr(choice, current).ok).toBeFalse();
  const mode = { cutFrom: "main", shipAlone: [] };
  current.launch.checkout = specLayout(spec(true).state, mode);
  current.launch.published = specLayout(spec(true).state, mode);
  expect(planInteractivePr(choice, current).ok).toBeFalse();
});

test("a conflicting second phase, holder or missing attachment blocks the entire group", () => {
  const changes: Partial<FlightRow>[] = [
    { workspace: "/moved" }, { alsoIn: ["/also"] }, { target: { newWorktree: "fresh" } }, { holder: "another" },
    { session: { status: "unknown" } }, { owner: "Other" }, { pr: "unknown" }, { prGroup: "a" },
    { pr: { number: 12, listed: false } }, { pr: { number: 12, listed: true, babysitting: true } },
    { pr: { number: 12, listed: true, held: true } }, { next: "changes requested" },
  ];
  for (const change of changes) {
    const current = evidence();
    Object.assign(current.board.lanes.inFlight[1]!, change);
    expect(planInteractivePr(choice, current).ok).toBeFalse();
  }
});

test("owner, board health, deployment dependencies, installation and workspace evidence must still agree", () => {
  const changes: ((current: InteractivePrEvidence) => void)[] = [
    ({ board }) => { board.me = "Taras"; },
    ({ node }) => { node.meta.owner = "Taras"; },
    ({ node }) => { node.meta.ownerInvalid = true; },
    ({ board }) => { board.base.mode = "offline"; },
    ({ board }) => { board.footer.prs = "unavailable"; },
    ({ board }) => { board.footer.observation = ["pending"]; },
    ({ board }) => { board.lanes.inFlight = []; },
    ({ board }) => board.lanes.needsYou.push({ kind: "deploy", spec: "alpha", phase: "1", waiting: ["alpha#3"] }),
    ({ board }) => board.lanes.needsYou.push({ kind: "deploy", spec: "infra", phase: "1", waiting: ["alpha#2"] }),
    ({ launch }) => { launch.clean = false; },
    ({ launch }) => { launch.placement = { kind: "busy", branch, path, holder: "someone" }; },
    ({ launch }) => { launch.installation.revision = "sha256:" + "d".repeat(64); },
    ({ launch }) => { launch.worktrees[0]!.head = base.head; },
    ({ launch }) => { launch.worktrees[0]!.isMain = true; },
    ({ launch }) => { launch.snapshot.sessions = [runtimeSession({ source: claude, id: "idle" }, { cwd: path + "/sub" })]; },
    ({ launch }) => { launch.snapshot.coverage = []; },
    (current) => { current.targets = [...current.targets, { ...current.targets[0]!, path: "/moved" }]; },
    (current) => { current.installations = [installation(claude)]; },
  ];
  for (const change of changes) {
    const current = evidence();
    change(current);
    expect(planInteractivePr(choice, current).ok).toBeFalse();
  }
});
