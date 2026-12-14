import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pickupPlan, readyPlan } from "../commands/managed-pickup-plan";
import type { Git } from "../core/git";
import { loadNodes } from "../graph/nodes";
import { FILES_ONLY } from "../plan/read-plans";
import type { EntryReceipt } from "../runtime/codex/entry-success";
import { fileProgress } from "../runtime/codex/file-progress";
import { validUpdate, type UpdateRequest } from "../runtime/codex/native-update";
import { observations, target } from "./claims-managed-fixture";
import { claimant } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("progress-proof-"); });
afterEach(() => tree.cleanup());
const pickup = { ...target, docs: "branch", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const receipt: EntryReceipt = { schema: 1, nonce: "original", claim: "claim", binding: "binding", pickup: "phase",
  registration: { kind: "skipped", reason: "branch" } };
const taskEvidence = "tests/checkout.ts";
const question = "b".repeat(64);

function fixture(body = "- [ ] First\n- [ ] Second\n") {
  const cwd = realpathSync(tree.root);
  const progress = "- [ ] Phase 1 — Work (phases/phase-1.md)\n";
  const files = new Map([["docs/specs/alpha/phases/phase-1.md", body], ["docs/specs/alpha/progress.md", progress]]);
  const phase = tree.spec("alpha", { "phases/phase-1.md": body, "progress.md": progress, "in-flight/phase-1.md": "Next" });
  const git: Git = {
    out(args) {
      if (!args.includes("ls-tree") || !args.includes(pickup.head)) throw Error("unexpected lookup");
      return { ok: true, value: "100644 blob " + "a".repeat(40) + "\t" + args.at(-1) };
    },
    run(args) {
      const key = args.at(-1)?.slice(pickup.head.length + 1);
      if (!key || !args.includes("show") || !files.has(key)) throw Error("unexpected file");
      return { code: 0, stdout: files.get(key)!, stderr: "" };
    },
  };
  const marker = join(cwd, "entry");
  const read = (proof = receipt) => fileProgress(git, cwd, pickup, marker, proof);
  const observed = observations(cwd);
  const inputs = { ...observed, remoteDocuments: [], plans: FILES_ONLY, nodes: loadNodes(cwd),
    base: { ...observed.base, branch: "main", sha: "c".repeat(40), fetch: { ok: true, value: undefined } as const },
    worktrees: observed.worktrees.map(row => ({ ...row, branch: pickup.branch })),
  };
  const actor = { own: claimant, user: "spec-tests" };
  return { marker, read, phase, inputs, actor };
}

test("only a verified held handoff can use the last tick and ordinary pickup still refuses completion", () => {
  const { read, inputs, actor, phase, marker } = fixture();
  expect(pickupPlan(inputs, pickup, actor).ok).toBeTrue();
  const one = read()?.plan("First", taskEvidence);
  expect(one?.complete).toBeFalse();
  expect(one?.apply("first", question).ok).toBeTrue();
  expect(readFileSync(join(phase.dir, "progress.md"), "utf8")).toContain("[ ] Phase 1");
  expect(read()?.plan("Second", taskEvidence)?.apply("first", question).ok).toBeTrue();
  const progress = read();
  if (!progress) throw Error("missing verified last tick");
  expect(progress.complete).toBeTrue();
  expect(progress.history?.revisions).toHaveLength(2);
  expect(pickupPlan(inputs, pickup, actor).ok).toBeFalse();
  expect(readyPlan(inputs, pickup, actor, () => progress.complete && progress.valid()).ok).toBeTrue();
  expect(read({ ...receipt, nonce: "substitute" })).toBeUndefined();
  const proof = readFileSync(marker + ".ticks", "utf8");
  writeFileSync(marker + ".ticks", proof.replace("first", "different"));
  expect(read()).toBeUndefined();
  rmSync(marker + ".ticks");
  expect(read()).toBeUndefined();
  expect(readyPlan(inputs, pickup, actor, () => progress.complete && progress.valid()).ok).toBeFalse();
});

test("repeating an open index cannot retarget the same turn", () => {
  const { read, phase, marker } = fixture();
  expect(read()?.plan("#1", taskEvidence)?.apply("worker", question).ok).toBeTrue();
  const receipt = readFileSync(marker + ".ticks", "utf8");
  expect(read()?.plan("#1", "other.ts")?.apply("worker", question).ok).toBeFalse();
  expect(readFileSync(marker + ".ticks", "utf8")).toBe(receipt);
  expect(readFileSync(join(phase.dir, "phases/phase-1.md"), "utf8")).toBe("- [x] First — tests/checkout.ts\n- [ ] Second\n");
  expect(read()?.plan("Second", taskEvidence)?.apply("worker", question).ok).toBeTrue();
  expect(read()?.complete).toBeTrue();
});

test("a prefix, a substituted target, changed bytes or an implicit gate cannot authorize progress", () => {
  const { read, phase, marker } = fixture("- [ ] First\n- [ ] Gate: notify users\n");
  expect(read()?.plan("Fir", taskEvidence)).toBeUndefined();
  expect(read()?.plan("#2", taskEvidence)).toBeUndefined();
  expect(read()?.plan("First", "evidence\n- [x] Injected")).toBeUndefined();
  const approved = read()?.plan("First", taskEvidence);
  writeFileSync(join(phase.dir, "phases/phase-1.md"), "- [x] Manual\n");
  expect(approved?.apply("turn", question).ok).toBeFalse();
  expect(read()).toBeUndefined();
  expect(() => readFileSync(marker + ".ticks")).toThrow();
  const input: UpdateRequest = { action: "update", spec: "alpha", phase: "1", task: "1.1", evidence: taskEvidence };
  expect(validUpdate(input)).toBeTrue();
  const injected = { ...input, expectedOwn: claimant, confirmed: true };
  expect(validUpdate(injected)).toBeFalse();
});
