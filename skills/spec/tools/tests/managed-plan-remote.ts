import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { writeManagedPlan } from "../commands/managed-plan";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { verifyWriter } from "../runtime/writer-contract";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import type { TestRepo } from "./git-repo";
import { claimant, claudeSource } from "./runtime-claim-factories";

export async function managedPlanChecks(repo: TestRepo, runner: Runner) {
  const projectDir = realpathSync(repo.dir);
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
  const sources = [claudeSource, claimant.source];
  const installations = [{ source: claudeSource, candidate: { ...candidate, root: "/other" } }, { source: claimant.source, candidate }];
  const generation = crypto.randomUUID();
  const origin = claimOriginKey(gitAt(projectDir, runner));
  if (!origin.ok) throw Error(origin.reason);
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
  const git = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => git("rev-parse", RECORD_REF);
  const initial = tip();
  const before = repo.git("status", "--porcelain");
  const edit = (expectedTip: string, pin: string) => withWorkspaceLease(projectDir, runner, async (verifyLease) => {
    const own = claimant;
    const verify = () => verifyWriter({
      projectDir, runner, own, installations, verifyLease,
      inspectCandidate: (root) => ({ ok: true, value: { ...candidate, root } }),
    }, pin);
    return writeManagedPlan(projectDir, {
      action: "plan", command: "task", expectedTip,
      intent: { spec: "beta", phase: "1", action: "edit", task: "1.2", text: "Test the schema" },
    }, {
      runner, boardSession: { own, sources, verifyLease: verify }, env: { CODEX_THREAD_ID: own.id }, now: () => new Date(),
    });
  });
  expect((await edit(initial, crypto.randomUUID())).ok).toBeFalse();
  expect(tip()).toBe(initial);
  expect(await edit(initial, generation)).toMatchObject({ ok: true, value: { kind: "landed", sha: tip() } });
  const landed = tip();
  expect(git("rev-parse", landed + "^")).toBe(initial);
  const doc = (path: string) => JSON.parse(git("show", landed + ":" + path));
  expect(doc(phaseDocPath("beta", "1")).tasks[1]).toEqual({ id: "1.2", text: "Test the schema", done: false });
  expect(doc(sessionDocPath(claimant))).toMatchObject({ ref: claimant, host: hostname(), spec: "beta", planVersion: 2 });
  expect((await edit(initial, generation)).ok).toBeFalse();
  expect(tip()).toBe(landed);
  expect(repo.git("status", "--porcelain")).toBe(before);
}
