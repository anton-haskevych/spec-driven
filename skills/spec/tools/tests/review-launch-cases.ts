import { expect } from "bun:test";
import { existsSync } from "node:fs";
import type { Runner } from "../core/run";
import { pendingPickup } from "../runtime/codex/pickup-state";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { createPlan, setupRoute } from "./review-route-fixture";

const scenarios = ["success", "wrong thread", "wrong turn", "prior"] as const;

function launch(mode: typeof scenarios[number]) {
  return async (repo: TestRepo, pilot: WorkingCopy, runner: Runner) => {
    const route = setupRoute(repo, pilot, runner);
    const { file, f, run, invoke, reply, reviewer, starts } = route;
    try {
      const head = await createPlan(route, repo, pilot);
      reply.mode = mode;
      const request = { action: "review", stage: "handoff" };
      const question = await run({ action: "review", stage: "question", host: "codex" });
      expect(question).toContain("Codex review with inherited permissions");
      f.approve(question, "invite-review");
      await run({ ...request, permissions: "all" }, 1);
      await run({ ...request, host: "claude" }, 1);
      expect(starts).toBeEmpty();
      const outcomes = await Promise.all([request, request].map(input => invoke(input, { script: "planning-request" })));
      expect(outcomes.filter(r => r.code === 0)).toHaveLength(mode === "success" ? 1 : 0);
      const receipt = pendingPickup(file);
      expect(receipt).toMatchObject({ head, successor: reviewer });
      expect(receipt?.reviewTurn).toBe(mode === "success" ? "orientation" : undefined);
      if (mode === "wrong thread") expect(receipt?.reviewAck).toBeNull();
      if (mode === "wrong turn") expect(receipt?.reviewAck).toBe("different");
      if (mode === "success") expect(receipt?.reviewMessage).toBe("input");
      await run(request, 1);
      await run({ action: "review", stage: "reconcile" }, mode === "success" ? 0 : 1);
      if (mode !== "success" && route.token) {
        f.finishAuthor();
        await run({ action: "review", slots: [3] }, 1, { CODEX_THREAD_ID: reviewer }, route.token);
      }
      expect(starts).toHaveLength(mode === "prior" ? 1 : 2);
      expect(pendingPickup(file)).toEqual(receipt);
      expect(existsSync(file + ".writer")).toBeFalse();
      expect(pilot.git("rev-parse", "HEAD")).toBe(head);
      expect(pilot.git("status", "--porcelain")).toBeEmpty();
    } finally {
      route.sessions.stop();
      route.catalog.stop();
    }
  };
}

export const reviewLaunchCases = scenarios.map(mode => ["packaged local review delivery with " + mode, launch(mode), 120000] as const);
