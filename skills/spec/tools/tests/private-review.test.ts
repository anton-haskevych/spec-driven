import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { PrivateReviewPorts, ReviewStage } from "../launch/private-review";
import { runInteractiveController } from "../runtime/codex/interactive-controller-run";

test("only the private controller can route the exact local review through the initiating installation", async () => {
  const stages: ReviewStage[] = [];
  const ports: PrivateReviewPorts = {
    kind: "review", spec: "cart", session: { source: LOCAL_CODEX, id: "author" },
    installation: { source: LOCAL_CODEX, root: "/plugin", skill: "/plugin/skills/spec/SKILL.md", version: "1", revision: "pinned" },
    async invite(stage, installation) {
      expect(installation).toEqual(ports.installation);
      stages.push(stage);
      return { ok: true, value: stage };
    },
  };
  const run = (...args: string[]) => runInteractiveController(args, undefined, undefined, ports);
  const launch = ["launch", "review", "cart"];
  expect((await runInteractiveController(launch)).ok).toBeFalse();
  for (const args of [["launch", "review", "other"], ["reply", ...launch, "hold"], [...launch, "--host", "claude"],
    ["receive"], ["launch", "prep", "cart"], [...launch, "--sandbox", "write"], ["reply", ...launch, "1"]])
    expect((await run(...args)).ok).toBeFalse();
  expect(stages).toBeEmpty();
  for (const args of [launch, ["confirm", ...launch], ["reply", ...launch, "--host", "codex"], ["reconcile", ...launch]])
    expect((await run(...args)).ok).toBeTrue();
  expect(stages).toEqual(["question", "confirm", "handoff", "reconcile"]);
});
