import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { phaseDeps } from "./command-deps";
import { phaseCommand } from "../commands/phase";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const PROGRESS = (phaseOne: string) => `## Phases\n${phaseOne}\n- [ ] Phase 2 — Open → \`phases/phase-2-open.md\`\n`;
const TICKED = "- [x] Phase 1 — Aggregate → `phases/phase-1-aggregate.md`";
const SPEC = "docs/specs/billing";

describe("phase deployed --land (real git)", () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = repoWithOrigin("spec-deployed-land-");
    repo.write(`${SPEC}/CLAUDE.md`, "---\nstatus: active\n---\n# Billing\n");
    repo.write(`${SPEC}/progress.md`, PROGRESS(TICKED));
    repo.write(`${SPEC}/phases/phase-1-aggregate.md`, "- [x] a\n");
    repo.write(`${SPEC}/phases/phase-2-open.md`, "- [ ] b\n");
    repo.commitAll("billing");
    repo.git("push", "-q", "origin", "main");
  });
  afterEach(() => repo.cleanup());

  const onOrigin = () => repo.git("--git-dir", repo.origin, "show", `main:${SPEC}/progress.md`);
  const land = () => phaseCommand(repo.dir, ["deployed", "billing", "1", "--date", "2026-10-12", "--land"],
    undefined, phaseDeps({ runner: isolatedRunner, env: {} }));

  test("writes the marker on origin's main in one commit and leaves the checkout alone", async () => {
    const head = repo.git("rev-parse", "HEAD");
    expect(await land()).toMatch(/^Phase 1 marked deployed 2026-10-12 on main \([0-9a-f]{7}\)$/);
    expect(onOrigin()).toContain(`${TICKED} · deployed 2026-10-12\n`);
    expect(repo.git("--git-dir", repo.origin, "log", "-1", "--format=%s", "main")).toBe("[deployed] billing phase 1");
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    const deployed = repo.git("--git-dir", repo.origin, "rev-parse", "main");
    expect(await land()).toBe("Phase 1 is already marked deployed");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(deployed);
    expect(repo.git("status", "--porcelain")).toBe("");
  });
});
