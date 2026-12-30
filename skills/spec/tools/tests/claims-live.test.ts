import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { Claim } from "../claims/claim";
import { heldByOthers, type HeldReaderDeps } from "../claims/live";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { Liveness } from "../runtime/liveness";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import { claim as claimOf } from "./factories";
import { gitStub, notARepoRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

describe("heldByOthers", () => {
  let tree: Tree, runner: Runner;
  beforeEach(() => {
    tree = createTree("spec-claims-live-");
    runner = gitStub({ commonDir: join(tree.root, ".git"), answers: [[["ps", "-o", "pid=,lstart=", "-p", String(process.pid)], { stdout: `${process.pid} start\n` }]] });
  });
  afterEach(() => {
    forgetClaims(gitAt(tree.root, runner));
    tree.cleanup();
  });
  const hold = (phase: string, sessionId: string, more: Partial<Claim> = {}) =>
    holdInHub(gitAt(tree.root, runner), claimOf({ spec: "a", phase, sessionId, workspace: "/w", claimedAt: "t", ...more }));
  const held = async (deps: Partial<HeldReaderDeps> = {}) => {
    const answer = await heldByOthers(tree.root, { runner, claudeHome: tree.root, env: {}, ...deps });
    if ("ok" in answer) throw new Error(answer.reason);
    return [...answer];
  };

  test("lists phases held by another live session, not the caller's own or a closed session's", async () => {
    tree.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: "s-other", cwd: "/w", procStart: "start", status: "busy", updatedAt: 1 }));
    hold("1", "s-other", { sessionName: "a execute 1" });
    hold("2", "s-me");
    hold("3", "s-closed");
    expect(await held({ env: { CLAUDE_CODE_SESSION_ID: "s-me" } })).toEqual([["a#1", "a execute 1"]]);
  });

  test("when liveness is unknown every other session's claim counts as held", async () => {
    hold("1", "s-other");
    expect(await held({ claudeHome: join(tree.root, "missing") })).toEqual([["a#1", "session s-other"]]);
  });

  test.each(["codex-0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee", "cloud-1a2b3c4d"])("%s is on no list and holds its claim until there is evidence that it ended", async (id) => {
    hold("1", id);
    const known = (liveness: Liveness) => held({ evidence: async () => new Map([[id, liveness]]) });
    const holds: [string, string][] = [["a#1", expect.any(String)]];
    expect(await held()).toEqual(holds);
    expect(await known({ kind: "unknown", reason: "no answer" })).toEqual(holds);
    expect(await known({ kind: "ended", proof: "turn-finished" })).toEqual([]);
  });

  test("outside a git repo nothing is held", async () => {
    hold("1", "s-other");
    expect(await held({ runner: notARepoRunner })).toEqual([]);
  });
});
