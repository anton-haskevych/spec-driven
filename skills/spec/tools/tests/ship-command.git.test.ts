import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { shipCommand } from "../commands/ship";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const claudeMd = (ship?: string) => `---\nstatus: active\n${ship === undefined ? "" : `ship: ${ship}\n`}---\n# Spec\n`;
const META = "docs/specs/a/CLAUDE.md";

describe("shipCommand (real git)", () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = repoWithOrigin("spec-ship-command-");
    repo.write(META, claudeMd());
    repo.commitAll("spec a");
    repo.git("push", "-q", "origin", "main");
  });

  afterEach(() => repo.cleanup());

  const onOrigin = (path: string) => repo.git("--git-dir", repo.origin, "show", `main:${path}`);

  test("lands ship: on origin without touching the checkout, then says it is already set", async () => {
    const head = repo.git("rev-parse", "HEAD");
    expect(await shipCommand(repo.dir, ["a", "hold-for-review"], isolatedRunner)).toMatch(/^ship: a is hold-for-review \([0-9a-f]{7}\)$/);
    expect(onOrigin(META)).toBe(claudeMd("hold-for-review").trim());
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(await shipCommand(repo.dir, ["a", "hold-for-review"], isolatedRunner)).toBe("ship: a is already hold-for-review");
  });
});
