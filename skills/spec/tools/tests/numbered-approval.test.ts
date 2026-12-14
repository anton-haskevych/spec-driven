import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import { numberedApproval } from "../launch/numbered-approval";
import { numberedTurn } from "../launch/numbered-choice";
import { checkNumberedPair } from "./numbered-pair-cases";

function assigned(spec: string): InteractiveTarget {
  return {
    spec, mode: "execute", phase: "1", group: "default", cwd: "/trees/" + spec, branch: "feat/" + spec,
    commit: "a".repeat(40), installation: { source: LOCAL_CODEX, root: "/selected", skill: "/selected/skills/spec/SKILL.md",
      revision: "sha256:" + "b".repeat(64), version: "1.2.3" },
  };
}

test("independent receiver evidence retains each reservation across a lost acknowledgement", () => {
  checkNumberedPair({
    preflight: "0".repeat(64), sender: "1".repeat(64), cwd: "/actor", actor: { source: LOCAL_CODEX, id: "launcher" },
    decisions: ["a".repeat(64), "b".repeat(64)], questions: ["c".repeat(64), "d".repeat(64)],
    targets: [{ number: 2, target: assigned("gamma") }, { number: 1, target: assigned("beta") }],
  });
});

test("a pair cannot substitute a host, extra authority, duplicate or third row, or enter single delivery", async () => {
  for (const args of [["2"], ["2", "1", "3"], ["2", "2"], ["1", "2", "--host", "claude"],
    ["1", "2", "--confirmed"], ["1", "2", "Yes, launch"]]) {
    for (const stage of ["prepare", "first", "second"] as const) {
      expect((await numberedApproval(stage, ["next", ...args])).ok).toBeFalse();
    }
  }
  const turn = { handoff: "handoff alpha 1", binding: "1".repeat(64), menu: "2".repeat(64), choice: "1" };
  expect(numberedTurn(turn)).toBeTrue();
  expect(numberedTurn({ ...turn, confirmations: ["a".repeat(64), "b".repeat(64)] })).toBeFalse();
});
