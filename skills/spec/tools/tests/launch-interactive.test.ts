import { expect, test } from "bun:test";
import { fullCommit } from "../core/commit";
import { launchRequest } from "../launch/request";

const commit = "c".repeat(40);
const args = ["execute", "checkout", "phase-2a"];

test("the requested launch phase is normalized once and the legacy resume grammar stays unchanged", () => {
  expect(launchRequest(args)).toEqual({ ok: true, value: { subCommand: "execute", spec: "checkout", target: "2a", hold: false } });
  expect(launchRequest(["resume", "checkout", "2a"]).ok).toBeFalse();
  expect(launchRequest(["resume", "checkout", "2a"], "interactive").ok).toBeTrue();
});

test("a selected commit must have the full object name", () => {
  expect(fullCommit(commit)).toBeTrue();
  expect(fullCommit("a".repeat(64))).toBeTrue();
  expect(fullCommit("a".repeat(12))).toBeFalse();
});

