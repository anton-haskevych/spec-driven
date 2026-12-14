import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import type { Holder } from "../claims/remote-payload";
import { loadNodes } from "../graph/nodes";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_LAYOUT } from "../record/layout";
import { parseCoordinationRequest } from "../runtime/codex/coordination-request";
import { implicitOrientation } from "../runtime/codex/managed-request";
import { parseTargetRequest, resolveManagedTarget } from "../runtime/codex/managed-target";
import type { SessionRef } from "../runtime/sessions";
import { observations, holder } from "./claims-managed-fixture";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { claimant, claimDocument, claudeSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { createTree, joinedFiles, type Tree } from "./tree";

const actor = { own: claimant, holder, originKey: "c".repeat(64) };
const spec = "alpha";
let tree: Tree;
let inputs: RuntimeBoardInputs;
const pick = (...args: string[]) => resolveManagedTarget(args, inputs, actor);

test("only a named resume or execute request can omit its phase at the private controller", () => {
  for (const mode of ["resume", "execute"]) {
    const args = [mode, spec];
    expect(implicitOrientation(args)).toEqual({ args, stage: "question" });
    expect(parseCoordinationRequest(args)).toEqual({ kind: "phase", argv: args });
  }
  const reply = ["reply", "resume", spec];
  expect(implicitOrientation(reply)).toEqual({ args: reply.slice(1), stage: "reply" });
  expect(parseCoordinationRequest(reply)).toEqual({ kind: "phase", argv: reply });
  for (const args of [["reply", "execute", spec], ["reply", ...reply], ["resume"], ["update", spec],
    ["resume", "--yes"], ["execute", "../alpha"], ["resume", spec, "1"], ["execute", spec, "--confirmed"],
    ["reply", "resume", spec, "Yes, resume"], ["resume", "alpha\n"]])
    expect(implicitOrientation(args)).toBeUndefined();
});

function writePlan(ids = ["1", "2a", "3"]) {
  const rows = ids.map(id => "- [ ] Phase " + id + " — Work (phases/phase-" + id + ".md)");
  tree.spec(spec, { "progress.md": rows.join("\n") + "\n" });
  for (const id of ids) tree.write("docs/specs/alpha/phases/phase-" + id + ".md",
    "---\nneeds: []\n---\n# Phase " + id + "\n\n## Deliverables\n- [ ] Build\n");
}

beforeEach(() => {
  tree = createTree();
  writePlan();
  inputs = observations(tree.root);
  inputs.nodes = loadNodes(inputs.currentPath, inputs.plans);
  inputs.base.sha = "a".repeat(40);
  inputs.thisHost = holder.host;
  inputs.snapshot.sessions = [runtimeSession(claimant, { cwd: inputs.currentPath, status: "busy" })];
  inputs.worktrees[0]!.branch = "feat/alpha";
  inputs.remoteDocuments = [];
});
afterEach(() => tree.cleanup());

function reservation(phase: string, ref: SessionRef = claimant, owner: Holder = holder) {
  const bare = claimDocument({ ref, phase, branch: "feat/alpha", workspace: inputs.currentPath });
  const sha = "d".repeat(40);
  const record = { ...bare.record, claimGeneration: crypto.randomUUID(), holder: owner };
  const remote = { document: { ...bare, record }, holder: owner, sha };
  const local = { ...bare, record: { ...record, originKey: actor.originKey, originClaimSha: sha } };
  return { local, remote };
}

test("explicit hints use the original request grammar, never a substitute phase", () => {
  for (const mode of ["resume", "execute"]) {
    for (const hint of [["2a"], ["phase-2a"], ["phase", "2a"], ["phase2A"]])
      expect(pick(mode, spec, ...hint)).toMatchObject({ ok: true, value: { mode, phase: "2a", choice: "explicit" } });
    for (const hint of [["4"], ["2a", "3"], ["--yes"], ["2a."], ["--session", "other"], ["2a\n"]])
      expect(pick(mode, spec, ...hint).ok).toBeFalse();
  }
  expect(parseTargetRequest(["execute", "2a"], () => true)?.name).toBe("2a");
  expect(parseTargetRequest(["execute", "2a"], () => false)?.phase).toBe("2a");
  expect(pick("handoff", spec, "1").ok).toBeFalse();
  writePlan(["2a", "2A"]);
  expect(pick("execute", spec, "2a").ok).toBeFalse();
  expect(pick("resume", spec).ok).toBeFalse();
});

test("a sole verified local and origin claim takes precedence over the first ready phase", () => {
  const mine = reservation("2a");
  inputs.documents = [mine.local];
  inputs.remoteDocuments = [mine.remote];
  const target = { spec, phase: "2a", choice: "held", ownership: "self" };
  for (const mode of ["resume", "execute"]) {
    expect(pick(mode)).toMatchObject({ ok: true, value: target });
    expect(pick(mode, spec)).toMatchObject({ ok: true, value: target });
    expect(pick(mode, spec, "2a")).toMatchObject({ ok: true, value: { ...target, choice: "explicit" } });
    expect(pick(mode, spec, "1").ok).toBeFalse();
  }
  const another = reservation("3");
  inputs.documents = [mine.local, another.local];
  inputs.remoteDocuments = [mine.remote, another.remote];
  expect(pick("resume", spec)).toMatchObject({ ok: false, reason: expect.stringContaining("Multiple claims") });
});

test("a namesake on another runtime, source, user or machine cannot select a phase as self", () => {
  for (const peer of [
    reservation("1", { ...claimant, source: claudeSource }), reservation("1", { ...claimant, source: otherCodexSource }),
    reservation("1", claimant, { ...holder, host: "elsewhere" }), reservation("1", claimant, { ...holder, user: "Other" }),
  ]) {
    inputs.remoteDocuments = [peer.remote];
    expect(pick("execute", spec, "next")).toMatchObject({ ok: true,
      value: { phase: "2a", choice: "ready", ownership: "unclaimed", note: expect.stringContaining("skipped 1") } });
    expect(pick("execute", spec, "1").ok).toBeFalse();
  }
});

test("missing, changed and displaced mirrors never trigger a different automatic pick", () => {
  const { local, remote } = reservation("1");
  for (const [documents, remoteDocuments] of [
    [[local], []], [[], [remote]], [[local], [{ ...remote, sha: "e".repeat(40) }]],
    [[local], [reservation("1").remote]], [[local], [reservation("1", { ...claimant, source: claudeSource }).remote]],
    [[{ ...local, record: { ...local.record, originKey: "a".repeat(64) } }], [remote]],
    [[{ ...local, claim: { ...local.claim, workspace: "/moved" } }], [remote]],
  ] as const) {
    inputs.documents = documents;
    inputs.remoteDocuments = remoteDocuments;
    expect(pick("resume", spec).ok).toBeFalse();
  }
});

test("ready ordering and dependency stops come from the effective file or joined plan", () => {
  expect(pick("execute", spec)).toMatchObject({ ok: true, value: { phase: "1", choice: "ready" } });
  tree.write("docs/specs/alpha/phases/phase-3.md", "---\nneeds: []\n---\n## Deliverables\n- [x] first\n- [ ] second\n");
  expect(pick("resume", spec)).toMatchObject({ ok: true, value: { phase: "3" } });
  const phases = [phaseDoc({ tasks: [task({ done: true })] }), phaseDoc({ id: "2a" }), phaseDoc({ id: "3", needs: ["2a"] })];
  joinedFiles(tree, phases);
  const view = viewOf(joinedDocs(spec, phases, { layout: RECORD_LAYOUT }), { kind: "at", sha: "f".repeat(40) });
  inputs.plans = planSourceOf({ kind: "read", live: true, view });
  inputs.nodes = loadNodes(inputs.currentPath, inputs.plans);
  expect(pick("resume", spec)).toMatchObject({ ok: true, value: { phase: "2a" } });
  expect(pick("execute", spec, "1").ok).toBeFalse();
  expect(pick("execute", spec, "3").ok).toBeFalse();
  inputs.plans = planSourceOf({ kind: "read", live: true, view }, 1);
  expect(pick("execute", spec).ok).toBeFalse();
});

test("incomplete evidence, duplicate specs and unavailable owners stop selection", () => {
  for (const update of [
    { remoteDocuments: undefined }, { thisHost: "another-machine" },
    { snapshot: { ...inputs.snapshot, coverage: inputs.snapshot.coverage.slice(0, 1) } },
    { snapshot: { ...inputs.snapshot, sessions: [runtimeSession(claimant, { cwd: inputs.currentPath })] } },
    { counts: { ...inputs.counts, duplicates: [spec] } }, { counts: { ...inputs.counts, unreadable: 1 } },
    { worktrees: [] }, { currentPath: join(inputs.currentPath, "other") },
  ]) expect(resolveManagedTarget(["execute", spec], { ...inputs, ...update }, actor).ok).toBeFalse();
  inputs.nodes.get(spec)!.meta.owner = "Different Person";
  expect(pick("execute", spec).ok).toBeFalse();
  inputs.nodes.get(spec)!.meta.owner = holder.user;
  tree.write("docs/specs/alpha/CLAUDE.md", "---\nowner: Different Person\n---\n");
  expect(pick("resume", spec).ok).toBeFalse();
});

test("a sole changed spec can orient the caller while competing changes need a name", () => {
  const states = new Map(inputs.states);
  inputs.workspaces = [{ path: inputs.currentPath, branch: "feat/alpha", isMain: false, states, branchOnly: new Map() }];
  expect(pick("resume")).toMatchObject({ ok: true, value: { spec, phase: "1" } });
  states.set("other", states.get(spec)!);
  expect(pick("execute")).toMatchObject({ ok: false, reason: expect.stringContaining("Multiple specs") });
  expect(pick("execute", spec)).toMatchObject({ ok: true, value: { spec, phase: "1" } });
});
