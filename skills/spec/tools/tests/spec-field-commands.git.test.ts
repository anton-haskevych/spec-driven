import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { focusCommand } from "../commands/focus";
import { issuesForWrittenFile } from "../hooks/spec-file-check";
import { ownerCommand } from "../commands/owner";
import { shipCommand } from "../commands/ship";
import { specStatusCommand } from "../commands/spec-status";
import { specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { activeFieldChecks } from "./active-field-remote";
import { fieldRequestChecks } from "./field-request-remote";
import { installedCodexFields } from "./installed-codex-field-cases";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { pairedFields } from "./paired-fields-remote";
import { pairedOffline } from "./paired-offline";
import { phaseDoc } from "./record-factories";

const NOW = new Date("2026-11-12T10:00:00Z");
const REAL_GIT_MS = 30_000;
const deps = { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW };

describe.each(["standalone", "registered", "offline", "lost"] as const)("active Claude field %s", mode => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("active-field-", [phaseDoc()]); });
  afterAll(() => repo?.cleanup());
  test("requires independent approval for the exact field and any pending replay",
    () => activeFieldChecks(repo, isolatedRunner, mode), 180_000);
});

describe.each(["standalone", "registered", "offline", "lost"] as const)("native field request %s", mode => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("native-field-", [phaseDoc()]); });
  afterAll(() => repo?.cleanup());
  test("binds the field or exact replay to a fresh approval and retains execution registrations",
    () => fieldRequestChecks(repo, isolatedRunner, mode), 180_000);
});

describe.each(["focus", "owner", "self"] as const)("installed Codex %s recovery", field => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("installed-field-", [phaseDoc()]); });
  afterAll(() => repo?.cleanup());
  test(field === "self" ? "owner me binds only the verified name across confirmation, interruption and replay"
    : "the original editor approves replay on the current board and preserves a human conflict",
    () => installedCodexFields(repo, isolatedRunner, field), 250_000);
});

test("private field commands bind the exact status, ship, focus and owner changes before sending", async () => {
  const repo = joinedRepo("installed-field-commands-", [phaseDoc()]);
  try { await installedCodexFields(repo, isolatedRunner, "online"); }
  finally { repo.cleanup(); }
}, 240_000);

describe("private paired fields", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("spec-paired-fields-", [phaseDoc()]); });
  afterAll(() => repo.cleanup());
  test("both installed writers require the current generation, actor and exact previous value",
    () => pairedFields(repo, isolatedRunner), 90_000);
});

describe("paired offline fields", () => {
  let repo: TestRepo;
  let peer: ReturnType<TestRepo["clone"]>;
  beforeAll(() => {
    repo = joinedRepo("paired-offline-", [phaseDoc()]);
    peer = repo.clone("independent");
  });
  afterAll(() => repo?.cleanup());
  test("registered writers replay the other host’s approved field once on the new tip and preserve conflicts",
    () => pairedOffline(repo, peer, isolatedRunner), 180_000);
});

describe("spec fields of a joined spec (real git)", () => {
  let repo: TestRepo;
  const onRecord = () => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${specDocPath("alpha")}`));
  const mainTip = () => repo.git("--git-dir", repo.origin, "rev-parse", "main");

  beforeEach(() => {
    repo = joinedRepo("spec-field-commands-");
  });
  afterEach(() => repo.cleanup());

  test("owner, ship, focus and spec-status write the record and put no commit on main", async () => {
    const main = mainTip();
    expect(await ownerCommand(repo.dir, ["alpha", "Taras"], isolatedRunner, deps)).toMatch(/^owner: alpha is Taras \([0-9a-f]{7}\)$/);
    expect(await shipCommand(repo.dir, ["alpha", "auto"], isolatedRunner, deps)).toMatch(/^ship: alpha is auto \([0-9a-f]{7}\)$/);
    expect(await focusCommand(repo.dir, ["add", "alpha", "must"], isolatedRunner, deps)).toMatch(/^focus: added alpha to must \([0-9a-f]{7}\)$/);
    expect(await specStatusCommand(repo.dir, ["alpha", "paused"], isolatedRunner, deps)).toMatch(/^spec-status: alpha is paused \([0-9a-f]{7}\)$/);
    expect(onRecord()).toMatchObject({ layout: 4, owner: "Taras", ship: "auto", focus: "must", status: "paused" });
    expect(mainTip()).toBe(main);
  }, REAL_GIT_MS);

  test("the same value again, a focus rule, and none", async () => {
    await ownerCommand(repo.dir, ["alpha", "Taras"], isolatedRunner, deps);
    expect(await ownerCommand(repo.dir, ["alpha", "Taras"], isolatedRunner, deps)).toBe("owner: alpha is already Taras");
    expect(await focusCommand(repo.dir, ["move", "alpha", "must"], isolatedRunner, deps)).toBe("focus move: alpha is not in focus");
    expect(await ownerCommand(repo.dir, ["alpha", "none"], isolatedRunner, deps)).toMatch(/^owner: alpha has no owner \([0-9a-f]{7}\)$/);
    expect(onRecord().owner).toBeUndefined();
  }, REAL_GIT_MS);
});

describe("a hand edit of a moved field (real git)", () => {
  let repo: TestRepo;
  afterEach(() => repo.cleanup());

  test("is blocked once the spec is upgraded, and passes before", async () => {
    repo = joinedRepo("spec-field-hook-");
    const file = join(repo.dir, "docs/specs/alpha/CLAUDE.md");
    writeFileSync(file, "---\nstatus: done\n---\n# Alpha\n");
    const errors = () => issuesForWrittenFile(file, repo.dir, isolatedRunner).filter((issue) => issue.severity === "error");
    expect(errors()).toEqual([]);
    writeFileSync(file, "---\nstatus: active\n---\n# Alpha\n");
    await ownerCommand(repo.dir, ["alpha", "Taras"], isolatedRunner, deps);
    writeFileSync(file, "---\nstatus: done\n---\n# Alpha\n");
    expect(errors().map((issue) => issue.problem)).toEqual([
      "alpha is on the board: its status lives in the record, so this edit changes nothing there. Undo it, then run `spec.ts spec-status alpha <status>`.",
    ]);
  }, REAL_GIT_MS);
});

describe("spec-status on a spec in files (real git)", () => {
  let repo: TestRepo;
  afterEach(() => repo.cleanup());

  test("lands status: on main", async () => {
    repo = repoWithOrigin("spec-status-files-");
    repo.write("docs/specs/beta/CLAUDE.md", "---\nstatus: draft\n---\n# Beta\n");
    repo.commitAll("beta");
    repo.git("push", "-q", "origin", "main");
    expect(await specStatusCommand(repo.dir, ["beta", "active"], isolatedRunner, deps)).toMatch(/^spec-status: beta is active \([0-9a-f]{7}\)$/);
    expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/beta/CLAUDE.md")).toContain("status: active");
    expect(await specStatusCommand(repo.dir, ["beta", "shipped"], isolatedRunner, deps)).toStartWith("spec-status: shipped is not a status here; use prep, draft,");
  }, REAL_GIT_MS);
});
