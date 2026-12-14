import { expect, test } from "bun:test";
import { parseHeldRequest } from "../launch/interactive-hold";
import { runInteractiveController } from "../runtime/codex/interactive-controller";

const command = ["launch", "babysit", "alpha", "A", "hold"];

test("only an explicit PR hold reaches the controller and missing authoritative PR reads never launch", async () => {
  for (const stage of ["question", "reply", "reconcile"] as const) {
    for (const host of [undefined, "codex", "claude"] as const) {
      const args = host ? [...command, "--host", host] : command;
      const argv = stage === "question" ? args : [stage, ...args];
      expect(parseHeldRequest(argv)).toEqual({ stage, spec: "alpha", phase: "A", hold: true,
        text: args.join(" "), ...(host && { host }) });
      expect(await runInteractiveController(argv)).toMatchObject({ ok: false, status: stage === "reconcile" ? "pending" : "blocked" });
    }
  }
});

test("PR selection cannot imply hold or import a head, permission or session", () => {
  for (const args of [
    command.slice(0, -1), [...command.slice(0, -1), "auto"], [...command, "merge"],
    ["launch", "babysit", "alpha", "hold", "hold"], ["launch", "execute", "alpha", "1", "hold"],
    ["reply", ...command, "Yes, launch"], ["reconcile", "reply", ...command],
    [...command, "--host", "auto"], [...command, "--session-id", "id"], [...command, "--number", "7"],
    [...command, "--head", "a".repeat(40)], [...command, "--host", "codex", "--host", "claude"],
  ]) expect(parseHeldRequest(args)).toBeUndefined();
});
