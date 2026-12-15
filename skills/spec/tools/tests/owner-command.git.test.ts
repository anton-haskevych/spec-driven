import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ownerCommand } from "../commands/owner";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const META = "docs/specs/a/CLAUDE.md";
const claudeMd = (owner?: string) => `---\nstatus: active\n${owner ? `owner: ${owner}\n` : ""}---\n\n# A\n`;

describe("ownerCommand (real git)", () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = repoWithOrigin("spec-owner-command-");
    repo.write(META, claudeMd());
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
  });

  afterEach(() => repo.cleanup());

  const onOrigin = () => repo.git("--git-dir", repo.origin, "show", `main:${META}`);

  test("lands a named owner on origin without touching the checkout, then says it is already set", async () => {
    const head = repo.git("rev-parse", "HEAD");
    expect(await ownerCommand(repo.dir, ["a", "taras"], isolatedRunner)).toMatch(/^owner: a is taras \([0-9a-f]{7}\)$/);
    expect(onOrigin()).toBe(claudeMd("taras").trim());
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(await ownerCommand(repo.dir, ["a", "taras"], isolatedRunner)).toBe("owner: a is already taras");
  });

  test("me is the configured git name; none removes the line", async () => {
    expect(await ownerCommand(repo.dir, ["a", "me"], isolatedRunner)).toMatch(/^owner: a is spec-tests \([0-9a-f]{7}\)$/);
    expect(onOrigin()).toBe(claudeMd("spec-tests").trim());
    expect(await ownerCommand(repo.dir, ["a", "none"], isolatedRunner)).toMatch(/^owner: a has no owner \([0-9a-f]{7}\)$/);
    expect(onOrigin()).toBe(claudeMd().trim());
    expect(await ownerCommand(repo.dir, ["a", "none"], isolatedRunner)).toBe("owner: a already has no owner");
  });
});
