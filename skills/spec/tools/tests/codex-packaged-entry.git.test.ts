import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { workersOf } from "../crew/read-workers";
import { createContextFixture } from "./context-fixture";
import { repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { valueOf } from "./hub-fixture";
import { packagedFixture } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let origin: TestRepo;
let repo: WorkingCopy;
let f: ReturnType<typeof packagedFixture>;

beforeEach(() => {
  tree = createTree("pkg-entry-");
  origin = repoWithOrigin("pkg-origin-");
  repo = origin.clone("pilot");
  f = packagedFixture(tree, repo);
  const fixture = createContextFixture();
  cpSync(join(fixture.project, "docs"), join(repo.dir, "docs"), { recursive: true });
  fixture.cleanup();
});
afterEach(() => { f?.stop(); origin?.cleanup(); tree?.cleanup(); });

// One phase from its start to its hand-off, typed by two Codex chats in a copy of the package, with a Codex server that
// only knows the chats. Nothing starts Claude.
test("a phase is started, worked on and handed over through the packaged entry alone", async () => {
  const { root, revision, cli, fixtureDaemon } = f;
  const home = dirname(root);
  const chat = (id: string, cwd = repo.dir) => {
    const { env, bin } = fixtureDaemon(id, home, "active", cwd);
    const claude = join(bin, "claude-ran");
    writeFileSync(join(bin, "claude"), `#!/bin/sh\ntouch "${claude}"\nexit 99\n`, { mode: 0o755 });
    async function type(...argv: string[]) {
      const { stdout, stderr, code } = await cli(argv, { ...env, HOME: home, GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "tester", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "tester", GIT_COMMITTER_EMAIL: "test@example.com" }, cwd);
      expect(code, stdout + stderr).toBe(0);
      expect(existsSync(claude)).toBeFalse();
      return stdout;
    }
    return type;
  };
  const dir = "docs/specs/checkout";
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: off\n---\n");
  appendFileSync(join(repo.dir, dir, "phases/phase-2.md"), "- [ ] total the receipts\n");
  repo.commitAll("Original plan");
  repo.git("push", "origin", "HEAD:main");

  const first = chat("01ab1234-1234-7123-a123-123456789abc");
  expect(await first("spec-status", "checkout")).toContain("1 of 2 done");
  const start = await first("--skill", join(root, "skills/spec-execute/SKILL.md"), "--request", "checkout 2", "--revision", revision);
  for (const part of [join(root, "skills/spec/execute.md"), "Picked: Phase 2"]) expect(start).toContain(part);
  const placed = /^Tree: (.+?) ·/m.exec(await first("trees", "place", "checkout", "2"))?.[1] ?? "";
  expect(placed).toStartWith(home + "/");

  const thread = "01ab1234-1234-7123-a123-123456789def", worker = chat(thread, placed);
  const rows = () => valueOf(workersOf(realpathSync.native(join(repo.dir, ".git"))));
  expect(await worker("claim", "take", "checkout", "2")).toContain("claim: took");
  expect(rows()).toMatchObject([{ session: "codex-" + thread, host: "codex", spec: "checkout", target: "2", cwd: placed, state: "started", slot: 1 }]);
  expect(await first("claim", "take", "checkout", "2")).toContain("claim refused");
  expect(await worker("phase", "tick", "checkout", "2", "#1")).toContain("ticked");
  const note = join(home, "note.md");
  writeFileSync(note, "Check receipt totals next.");
  await worker("phase", "note", "checkout", "2", "--file", note);
  repo.git("-C", placed, "add", dir);
  repo.git("-C", placed, "commit", "-m", "Handoff");
  expect(await worker("publish-docs", "checkout")).toContain("published");
  expect(await worker("claim", "release", "checkout")).toContain("claim: released");
  await worker("session", "end");
  expect(rows()).toMatchObject([{ state: "released" }]);

  repo.git("pull", "--ff-only", "origin", "main");
  expect(await first("spec", "resume checkout")).toContain("Check receipt totals next.");
}, 60_000);

test("inspecting the package asks no Codex server", async () => {
  const { root, version, revision } = f, { env, methods } = f.fixtureDaemon();
  const { stdout, code } = await f.cli(["--assets"], env);
  expect([code, JSON.parse(stdout)]).toEqual([0, { root, version, revision }]);
  expect(methods).toEqual([]);
});
