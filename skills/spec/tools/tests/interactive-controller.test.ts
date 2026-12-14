import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { runInteractiveController } from "../runtime/codex/interactive-controller";
import { launchPrompt } from "../runtime/codex/launch";

test("the private launch controller refuses imported approvals and receiver identities", async () => {
  const calls: string[] = [];
  const unexpected = async (): Promise<never> => {
    calls.push("catalog");
    throw Error("unexpected discovery");
  };
  const readers: RestartCatalogs = { codex: { source: LOCAL_CODEX, request: unexpected }, claude: { run: unexpected } };
  const launch = ["launch", "execute", "alpha", "1"];
  for (const args of [
    [], ["launch", "prep", "alpha"], ["reply", "launch", "prep", "alpha"], ["reply", "receive"], ["receive", "alpha", "1"], ["receive", "--thread", "mine"],
    ["receive", "--receipt", "receipt"], ["receive", "--catalog", "catalog"], ["receive", "--confirmed"],
    ["reply", ...launch, "Yes, launch"], ["reconcile", ...launch, "--id", "attempt"],
    [...launch, "--terminal", "tmux"], [...launch, "--model", "override"], [...launch, "--permissions", "override"],
  ]) expect(await runInteractiveController(args, readers)).toMatchObject({ ok: false, status: "blocked" });
  expect(calls).toEqual([]);
});

test("only the exact execute prompt asks the receiver to enter through the private handshake", () => {
  const root = "/selected plugin";
  const target: InteractiveTarget = {
    spec: "alpha", mode: "execute", phase: "1", branch: "feat/alpha", group: "default", cwd: "/work",
    commit: "a".repeat(40), installation: {
      source: LOCAL_CODEX, root, revision: "sha256:" + "c".repeat(64), skill: root + "/skills/spec/SKILL.md", version: "1.2.3",
    },
  };
  const text = launchPrompt(target);
  expect(text).toContain("interactive-controller.ts");
  expect(text).toContain("single argument receive");
  expect(text).toContain("Continue only with the returned working pack");
  expect(launchPrompt({ ...target, mode: "resume" })).not.toContain("runReceivedExecute");
  expect(launchPrompt({ ...target, mode: "babysit", phase: "default", prNumber: 7, hold: true })).not.toContain("runReceivedExecute");
});
