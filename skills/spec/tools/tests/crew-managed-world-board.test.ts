import { afterEach, beforeEach, expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { managedTick } from "./support/crew/managed-tick";
import { managedWorldReader, type ManagedWorldSample } from "./support/crew/managed-world";
import type { ManagedChoice } from "./support/crew/managed-world-offers";
import { notOpenedPrDoc, prBranch } from "../plan/docs/pr-doc";
import { prDocPath, questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { viewOfTexts } from "../record/view";
import { legacyClaudeRef } from "../sessions/own";
import { baseRef, boardInputs, NOW, prRow, specFixture, workspaceView } from "./board-factories";
import { fixture, run, unwrap, world } from "./crew-tick-fixture";
import { prView } from "./pr-factories";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { claimDocument, codexSource, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("managed-board-"); });
afterEach(() => tree.cleanup());

const base = { url: "/origin", branch: "main", head: "a".repeat(40) };
const own = legacyClaudeRef("controller");
const installations = [own.source, codexSource].map(source => ({
  source, root: "/plugin", version: "1", revision: "sha256:" + "c".repeat(64), skill: "/plugin/skills/spec/SKILL.md",
}));

function setup(names: string[], refresh?: (sample: ManagedWorldSample) => void) {
  const f = fixture(tree, world());
  const current = f.input.expected;
  current.owner.session = own;
  const docs = new Map<string, string>();
  const choices: ManagedChoice[] = names.map((spec, i) => {
    const owner = spec === "other" ? "taras" : spec === "shared" ? undefined : "anton";
    const specBranch = spec === "lanes" ? { cutFrom: base.head, shipAlone: [] } : undefined;
    const assignment = { path: "/work/" + spec, branch: prBranch(spec, "A"), head: "b".repeat(40), base };
    const pr = spec.startsWith("pr");
    const phase = phaseDoc({ pr: "A", tasks: [task({ done: pr, evidence: pr ? "built" : undefined })] });
    const number = pr ? i + 1 : undefined;
    const group = notOpenedPrDoc(spec, "A");
    const entries = {
      ...joinedDocs(spec, [phase], { layout: 4, owner, status: "active", specBranch, ship: spec === "shared" ? "auto" : undefined }),
      [prDocPath(spec, "A")]: pr ? { ...group, state: "open", number, headRefOid: assignment.head } : group,
      ...(specBranch ? { [prDocPath(spec, "default")]: notOpenedPrDoc(spec, "default") } : {}),
      ...(spec === "gate" ? { [questionDocPath(spec, "q1")]: questionDoc({ about: "gate#1:1.1", kind: "gate" }) } : {}),
    };
    for (const [path, value] of Object.entries(entries)) docs.set(path, JSON.stringify(value));
    const target = pr ? { spec, kind: "babysit" as const, id: "A" } : { spec, kind: "execute" as const, id: "1" };
    return { target, owner: owner ?? null, assignment, hold: false, number };
  });
  const view = viewOfTexts(docs, { kind: "at", sha: "d".repeat(40) });
  const plans = planSourceOf({ kind: "read", view, live: true });
  const joined = names.map(spec => plans.joined(spec)!);
  const specs = joined.map(plan => {
    const { name, owner, ship, specBranch } = plan.spec;
    const entry = specFixture(name, { meta: { owner, ship } });
    entry.node.specBranch = specBranch;
    entry.state = joinedSpecState(entry.node.spec, () => undefined, plan);
    entry.node.phases = plans.marks(name)!;
    return entry;
  });
  const worktrees = choices.map(({ assignment: { path, branch, head } }) => ({
    path, branch, head, locked: false, detached: false, prunable: false, isMain: false,
  }));
  const prs = choices.flatMap(({ assignment: { branch, head }, number }) => number ? [prRow({ branch, number, headRefOid: head })] : []);
  const { sessions, claims, ownSessionId, ...inputs } = boardInputs([...specs, specFixture("files")], {
    base: baseRef({ sha: base.head }), plans, prs: { ok: true, value: prs },
    prDocs: new Map(names.map(name => [name, plans.prs(name)!])), joinedActivity: joinedActivity(joined, worktrees, plans.prs),
    workspaces: worktrees.map(w => workspaceView(w.path, [], { branch: w.branch })), worktreePaths: worktrees.map(w => w.path),
  });
  const boardRun = run();
  const sample: ManagedWorldSample = {
    sample: "", caller: current.owner, current, coverage: "complete", legacy: [], otherRepositoryReservations: [],
    run: boardRun, state: "running", caps: boardRun.caps, otherRuns: [], held: [], now: NOW,
    inputs: {
      ...inputs, snapshot: { sessions: [runtimeSession(own)], coverage: installations.map(({ source }) => ({ source, state: "complete" })) },
      claims: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set(), local: [], remote: [],
      documents: [], remoteDocuments: [], baseStates: inputs.states, worktrees,
    },
    projectShip: "hold-for-review", installations,
    checkouts: choices.map(({ assignment, number }, i) => ({
      assignment, clean: true, checkout: specLayout(specs[i]!.state, specs[i]!.node.specBranch),
      pr: number ? {
        ...prView({ number, headRefName: assignment.branch, headRefOid: assignment.head }),
        origin: base.url, crossRepository: false, baseRefOid: base.head, labels: [], review: "none", deployment: "clear",
      } : undefined,
    })),
  };
  f.ports.read = managedWorldReader(choices, async (nonce, verify, request) => {
    expect(verify().ok).toBeTrue();
    if (request) refresh?.(sample);
    return { ok: true, value: { ...sample, sample: nonce } };
  });
  return { ...f, sample, prs };
}

test("board crews use ranked joined work, per-spec ship settings, open crews and lane exclusions", async () => {
  const f = setup(["shared", "lanes", "other", "gate", "paused", "busy", "alpha"]);
  f.sample.otherRuns = [run({ spec: "paused", state: "paused" }), run({ spec: "alpha", state: "finished" })];
  f.sample.inputs.documents = [claimDocument({ spec: "busy", phase: "1" })];
  const { world } = unwrap(await f.ports.read("nonce", () => ({ ok: true, value: true })));
  expect(world.questions.map(q => q.spec)).toEqual(["gate"]);
  expect(world.ready.map(row => row.spec)).toEqual(["alpha", "busy", "shared"]);
  expect((await f.tick()).map(a => a.state)).toEqual(["owned", "owned"]);
  expect(f.launched.map(r => r.target.spec)).toEqual(["alpha", "shared"]);
  expect(f.holds).toEqual([true, false]);
  expect(await f.tick()).toEqual([]);
});

test("another board controller or mismatched run cannot select work", async () => {
  const f = setup(["alpha"]);
  f.sample.otherRuns = [run()];
  expect((await managedTick(f.input, f.ports)).ok).toBeFalse();
  f.sample.otherRuns = [];
  f.sample.run.spec = "alpha";
  expect((await managedTick(f.input, f.ports)).ok).toBeFalse();
  expect(f.launched).toEqual([]);
});

test("a spec crew taking over before reservation removes just its own offers", async () => {
  const f = setup(["alpha", "beta"], sample => { sample.otherRuns = [run({ spec: "alpha" })]; });
  expect((await f.tick()).map(a => a.state)).toEqual(["refused", "owned"]);
  expect(f.launched.map(r => r.target.spec)).toEqual(["beta"]);
});

test("same-named PR groups on different specs have independent approval holds and worker slots", async () => {
  const f = setup(["pr-held", "pr-ready", "alpha"]);
  f.prs[0]!.labels = ["hold-for-review"];
  f.prs[0]!.review = "approved";
  const pr = f.sample.checkouts[0]!.pr!;
  pr.review = "approved";
  pr.reviewedHead = pr.headRefOid;
  const { world } = unwrap(await f.ports.read("nonce", () => ({ ok: true, value: true })));
  expect(world.held).toContainEqual({ kind: "babysit", spec: "pr-held", id: "A" });
  await f.tick();
  expect(f.launched.map(r => r.target.spec)).toEqual(["alpha", "pr-ready"]);
  expect(f.holds).toEqual([true, true]);
});

test("an exact-head approval cannot be reused if its reviewed head changes during reservation", async () => {
  const f = setup(["pr-ready"], sample => { sample.checkouts[0]!.pr!.reviewedHead = base.head; });
  f.prs[0]!.review = "approved";
  const pr = f.sample.checkouts[0]!.pr!;
  pr.review = "approved";
  pr.reviewedHead = pr.headRefOid;
  expect((await f.tick()).map(a => a.state)).toEqual(["refused"]);
  expect(f.launched).toEqual([]);
});
