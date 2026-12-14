import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { RuntimeBoardInputs } from "../board/load";
import { pickupPlan } from "../commands/managed-pickup-plan";
import { loadNodes } from "../graph/nodes";
import { FILES_ONLY } from "../plan/read-plans";
import { prRow } from "./board-factories";
import { observations, target } from "./claims-managed-fixture";
import { claimant, claimDocument, claudeSource, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const request = { ...target, docs: "branch", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const actor = { own: claimant, user: "spec-tests" };
let tree: Tree;
let inputs: RuntimeBoardInputs;

beforeEach(() => {
  tree = createTree();
  tree.spec("alpha", {
    "progress.md": "- [ ] Phase 1 — Work (phases/phase-1.md)\n",
    "phases/phase-1.md": "---\nneeds: []\n---\n- [ ] Work\n",
    "in-flight/phase-1.md": "Next task",
  });
  const observed = observations(realpathSync(tree.root));
  inputs = {
    ...observed, remoteDocuments: [], plans: FILES_ONLY, nodes: loadNodes(tree.root),
    base: { ...observed.base, branch: "main", sha: "b".repeat(40), fetch: { ok: true, value: undefined } },
    worktrees: observed.worktrees.map((row) => ({ ...row, branch: request.branch })),
  };
});
afterEach(() => tree.cleanup());

test("requires complete native and remote coverage for the exact active checkout", () => {
  expect(pickupPlan(inputs, request, actor)).toMatchObject({ ok: true, value: { note: "Next task" } });
  expect(pickupPlan({ ...inputs, remoteDocuments: undefined }, request, actor).ok).toBeFalse();
  const { snapshot } = inputs;
  const unavailable = { source: claudeSource, state: "unavailable", reason: "offline" } as const;
  inputs.snapshot = { ...snapshot, coverage: [...snapshot.coverage, unavailable] };
  expect(pickupPlan(inputs, request, actor).ok).toBeFalse();
  inputs.snapshot = { ...snapshot, sessions: [runtimeSession(claimant, { cwd: "/wrong" })] };
  expect(pickupPlan(inputs, request, actor).ok).toBeFalse();
  inputs.snapshot = { ...snapshot, coverage: snapshot.coverage.filter(({ source }) => source.runtime !== "claude") };
  expect(pickupPlan(inputs, request, actor).ok).toBeFalse();
});

test("a held phase or PR group blocks pickup even when the display hides a mirror", () => {
  for (const phase of ["1", "pr-default"]) {
    const document = claimDocument({ phase });
    expect(pickupPlan({ ...inputs, documents: [document] }, request, actor).ok).toBeFalse();
    const remote = { document, holder: { user: actor.user, host: "other" }, sha: "c".repeat(40) };
    expect(pickupPlan({ ...inputs, remoteDocuments: [remote] }, request, actor).ok).toBeFalse();
  }
  inputs.documents = [claimDocument({ phase: "2" })];
  expect(pickupPlan(inputs, request, actor).ok).toBeTrue();
});

test("fresh is explicit and refuses notes, progress, uncertain activity and unpublished work", () => {
  const fresh = { ...request, fresh: true } as const;
  const spec = inputs.nodes.get("alpha")!.spec;
  const base = () => new Map([["alpha", FILES_ONLY.state(spec)]]);
  const check = () => pickupPlan({ ...inputs, baseStates: base() }, fresh, actor);
  inputs.base = { ...inputs.base, sha: fresh.head };
  expect(check().ok).toBeFalse();
  tree.write("docs/specs/alpha/in-flight/phase-1.md", "  ");
  expect(check().ok).toBeFalse();
  rmSync(join(spec.dir, "in-flight/phase-1.md"));
  expect(check()).toMatchObject({ ok: true, value: { fresh: true } });
  inputs.prs = { ok: true, value: [prRow({ branch: request.branch })] };
  expect(check().ok).toBeFalse();
  inputs.prs = { ok: true, value: [] };
  expect(pickupPlan(inputs, request, actor).ok).toBeFalse();
  expect(pickupPlan(inputs, fresh, actor).ok).toBeFalse();
  inputs.joinedActivity = new Map([["alpha#1", { wipIn: [inputs.currentPath], tickedIn: [] }]]);
  expect(check().ok).toBeFalse();
  inputs.joinedActivity = new Map();
  inputs.base = { ...inputs.base, sha: "b".repeat(40) };
  expect(check().ok).toBeFalse();
  inputs.base = { ...inputs.base, sha: fresh.head };
  for (const entry of ["# Empty", "- [x] Started\n- [ ] Next"]) {
    tree.write("docs/specs/alpha/phases/phase-1.md", entry);
    expect(check().ok).toBeFalse();
  }
  tree.write("docs/specs/alpha/phases/phase-1.md", "- [ ] Work");
  tree.write("docs/specs/alpha/in-flight.md", "Earlier work");
  expect(check().ok).toBeFalse();
});

test("file pickup enforces owner, spec and phase dependencies, open state and a phase-specific note", () => {
  const check = () => pickupPlan(inputs, request, actor);
  for (const meta of ["owner: Another", "owner: []", "needs: [beta]", "status: paused", "stale: revised scope", "status: abandoned"]) {
    tree.write("docs/specs/alpha/CLAUDE.md", "---\n" + meta + "\n---\n");
    expect(check().ok).toBeFalse();
  }
  tree.write("docs/specs/alpha/CLAUDE.md", "# Alpha\n");
  for (const meta of ["needs: [7]", "needs-deployed: [7]", "needs: [false]"]) {
    tree.write("docs/specs/alpha/phases/phase-1.md", "---\n" + meta + "\n---\n# Work\n");
    expect(check().ok).toBeFalse();
  }
  tree.write("docs/specs/alpha/phases/phase-1.md", "# Work\n");
  expect(check().ok).toBeTrue();
  tree.write("docs/specs/alpha/in-flight/phase-1.md", "## Needs you\n- Parked 2026-12-12: Which policy?\n");
  expect(check().ok).toBeFalse();
  tree.write("docs/specs/alpha/in-flight/phase-1.md", " \n");
  tree.write("docs/specs/alpha/in-flight.md", "Generic");
  expect(check().ok).toBeFalse();
  tree.write("docs/specs/alpha/in-flight/phase-1.md", "Next");
  tree.write("docs/specs/alpha/progress.md", "- [x] Phase 1 — Work (phases/phase-1.md)\n");
  expect(check().ok).toBeFalse();
});
