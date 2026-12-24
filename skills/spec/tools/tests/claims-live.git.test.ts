import { gitAt } from "../core/git";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { heldByOthers } from "../claims/live";
import type { Claim } from "../claims/claim";
import { forgetClaims, holdInHub } from "./claims-in-hub";
import type { RunOptions } from "../core/run";
import type { Liveness } from "../runtime/liveness";
import { claim as claimOf } from "./factories";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { createTree, type Tree } from "./tree";

describe("heldByOthers", () => {
  const progress = "docs/specs/alpha/progress.md";
  const published = "- [ ] Phase 1 — Published → phases/phase-1.md\n";
  const feature = "feat/published";
  let repo: TestRepo;
  let author: WorkingCopy;
  let checkout: WorkingCopy;
  let claude: Tree;
  const runner = { run: (argv: readonly string[], options?: RunOptions) => (argv[0] === "ps" ? { code: 0, stdout: `${process.pid} start\n`, stderr: "" } : isolatedRunner.run(argv, options)) };
  const claim = (spec: string, phase: string, sessionId: string, sessionName?: string): Claim => claimOf({ spec, phase, sessionId, ...(sessionName ? { sessionName } : {}), workspace: "/w", claimedAt: "t" });
  const live = (sessionId: string) =>
    claude.write(`sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId, cwd: "/w", procStart: "start", status: "busy", updatedAt: 1 }));

  beforeAll(() => {
    repo = repoWithOrigin("spec-claims-live-");
    repo.write("docs/specs/alpha/CLAUDE.md", "# Alpha");
    repo.write(progress, published);
    repo.write("docs/specs/alpha/phases/phase-1.md", "## Deliverables\n- [ ] A\n");
    repo.commitAll("published spec");
    repo.git("push", "origin", "main");
    author = repo.clone("publisher");
    author.git("switch", "-c", feature);
    author.git("push", "origin", feature);
    checkout = repo.clone("reader");
    checkout.git("switch", feature);
  });
  afterEach(() => {
    repo.write(progress, published);
    forgetClaims(gitAt(repo.dir, isolatedRunner));
    claude?.cleanup();
  });
  afterAll(() => repo.cleanup());

  test("lists phases held by another live session, not the caller's own or a closed session's", async () => {
    claude = createTree("spec-claims-live-claude-");
    live("s-other");
    holdInHub(gitAt(repo.dir, isolatedRunner), claim("a", "1", "s-other", "a execute 1"));
    holdInHub(gitAt(repo.dir, isolatedRunner), claim("a", "2", "s-me"));
    holdInHub(gitAt(repo.dir, isolatedRunner), claim("a", "3", "s-closed"));
    const held = await heldByOthers(repo.dir, { runner, claudeHome: claude.root, env: { CLAUDE_CODE_SESSION_ID: "s-me" } });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "a execute 1"]]);
  });

  test("when liveness is unknown every other session's claim counts as held", async () => {
    claude = createTree("spec-claims-live-claude-");
    holdInHub(gitAt(repo.dir, isolatedRunner), claim("a", "1", "s-other"));
    const held = await heldByOthers(repo.dir, { runner, claudeHome: join(claude.root, "missing"), env: {} });
    if ("ok" in held) throw new Error(held.reason);
    expect([...held]).toEqual([["a#1", "session s-other"]]);
  });

  test.each(["codex-0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee", "cloud-1a2b3c4d"])("%s is on no list and holds its claim until there is evidence that it ended", async (id) => {
    claude = createTree("spec-claims-live-claude-");
    holdInHub(gitAt(repo.dir, isolatedRunner), claim("a", "1", id));
    const deps = { runner, claudeHome: claude.root, env: {} };
    const held = new Map([["a#1", expect.any(String)]]);
    const known = (liveness: Liveness) => heldByOthers(repo.dir, { ...deps, evidence: async () => new Map([[id, liveness]]) });
    expect(await heldByOthers(repo.dir, deps)).toEqual(held);
    expect(await known({ kind: "unknown", reason: "no answer" })).toEqual(held);
    expect(await known({ kind: "ended", proof: "turn-finished" })).toEqual(new Map());
  });

  test("outside a git repo nothing is held", async () => {
    claude = createTree("spec-claims-live-claude-");
    expect(await heldByOthers(claude.root, { runner, claudeHome: claude.root, env: {} })).toEqual(new Map());
  });
});
