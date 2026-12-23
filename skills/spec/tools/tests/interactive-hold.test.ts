import { expect, test } from "bun:test";
import { parseHeldRequest } from "../launch/interactive-hold";

const command = ["launch", "babysit", "alpha", "A", "hold"];

test("PR selection cannot imply hold or import a head, permission or session", () => {
  for (const args of [
    command.slice(0, -1), [...command.slice(0, -1), "auto"], [...command, "merge"],
    ["launch", "babysit", "alpha", "hold", "hold"], ["launch", "execute", "alpha", "1", "hold"],
    ["reply", ...command, "Yes, launch"], ["reconcile", "reply", ...command],
    [...command, "--host", "auto"], [...command, "--session-id", "id"], [...command, "--number", "7"],
    [...command, "--head", "a".repeat(40)], [...command, "--host", "codex", "--host", "claude"],
  ]) expect(parseHeldRequest(args)).toBeUndefined();
});
