import { describe, expect, test } from "bun:test";
import { remoteHeldClaims, withoutTakenOver } from "../claims/held";
import { gitAt } from "../core/git";
import { strictRunner } from "./stub-runner";
import type { HeldClaim } from "../claims/rules";
import { heldClaim } from "./factories";

const held = (sessionId: string, phase: string, status: HeldClaim["status"] = "live"): HeldClaim =>
  heldClaim(status, { phase, sessionId, workspace: "/work/alpha", claimedAt: "2026-10-01T00:00:00Z" });

describe("withoutTakenOver", () => {
  test("origin is the arbiter: a local claim whose phase another machine took over is dropped", () => {
    const local = [held("mine", "4"), held("mine", "5")];
    const remote = [held("theirs", "4", "remote")];
    expect(withoutTakenOver(local, remote)).toEqual([held("mine", "5")]);
  });

  test("with no remote claims the local ones stand", () => {
    expect(withoutTakenOver([held("mine", "4")], [])).toEqual([held("mine", "4")]);
  });
});

test("an equal native ID on another machine still displaces the same target", () => {
  expect(withoutTakenOver([held("same", "4")], [held("same", "4", "remote")])).toEqual([]);
});

test("offline origin retains legacy local behavior, but unreadable advertised claims block action", () => {
  const remote = [["git", "remote", "get-url", "origin"], { stdout: "remote" }] as const;
  const listing = ["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"];
  const offline = { code: 1, stderr: "unreachable" };
  const read = (runner: ReturnType<typeof strictRunner>) => remoteHeldClaims(gitAt("/repo", runner), []);
  expect(read(strictRunner([[remote[0], offline]]))).toEqual({ ok: true, value: [] });
  expect(read(strictRunner([remote, [listing, offline]]))).toEqual({ ok: true, value: [], unchecked: expect.stringContaining("unreachable") });
  expect(read(strictRunner([remote, [listing, { stdout: "bad advertisement" }]]))).toMatchObject({ ok: false });
});
