import { afterEach, beforeEach, expect, test } from "bun:test";
import type { RuntimeBoardInputs } from "../board/load";
import { pickupPlan } from "../commands/managed-pickup-plan";
import { loadNodes } from "../graph/nodes";
import { FILES_ONLY } from "../plan/read-plans";
import { observations, target } from "./claims-managed-fixture";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const request = { ...target, docs: "branch", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
let tree: Tree;
let inputs: RuntimeBoardInputs;
const pick = () => pickupPlan(inputs, request, { own: claimant, user: "spec-tests" });

beforeEach(() => {
  tree = createTree();
  tree.spec("alpha", {
    "progress.md": "- [ ] Phase 1 — Work (phases/phase-1.md)\n",
    "phases/phase-1.md": "---\nneeds: []\n---\n- [ ] Work\n",
    "in-flight/phase-1.md": "Next task",
  });
  const board = observations(tree.root);
  inputs = { ...board, remoteDocuments: [], plans: FILES_ONLY, nodes: loadNodes(tree.root),
    base: { ...board.base, branch: "main", sha: "b".repeat(40), fetch: { ok: true, value: undefined } },
    worktrees: board.worktrees.map(row => ({ ...row, branch: request.branch })),
  };
  expect(pick().ok).toBeTrue();
});
afterEach(() => tree.cleanup());

test.each(["verified-absent", "unavailable", "missing"] as const)("paired pickup refuses peer coverage marked %s", state => {
  const coverage = inputs.snapshot.coverage.filter(row => row.source.runtime !== "claude");
  if (state !== "missing") coverage.push({ source: claudeSource, state, reason: "hold" });
  inputs.snapshot.coverage = coverage;
  expect(pick().ok).toBeFalse();
});

test("a locked checkout cannot be used for phase pickup", () => {
  inputs.worktrees[0]!.locked = true;
  expect(pick().ok).toBeFalse();
});
