import { expect } from "bun:test";
import { dirname, join } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { planCommand } from "../commands/plan";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { JoinDeps } from "../commands/join";
import type { packagedFixture } from "./packaged-entry-fixture";
import { withSettings } from "./tree";

function nativeUpdate(f: ReturnType<typeof packagedFixture>) {
  const home = dirname(f.root);
  const { bin, env } = f.fixtureDaemon("01ab1234-1234-7123-a123-123456789abc", home, "active");
  const trap = join(bin, "unexpected");
  writeFileSync(join(bin, "claude"), '#!/bin/sh\ntouch "' + trap + '"\nexit 99\n', { mode: 0o755 });
  const invoke = (request: string, ...args: string[]) => f.cli([
    "--skill", join(f.root, "skills/spec-update/SKILL.md"), "--request", request,
    "--revision", f.revision, ...args.length ? ["--", ...args] : [],
  ], { ...env, HOME: home, GIT_AUTHOR_NAME: "tester", GIT_AUTHOR_EMAIL: "test@example.org",
    GIT_COMMITTER_NAME: "tester", GIT_COMMITTER_EMAIL: "test@example.org", GIT_ALLOW_PROTOCOL: "file" });
  return { home, env, trap, invoke };
}

async function prepare(repo: WorkingCopy, home: string, deps: JoinDeps) {
  withSettings(repo);
  const file = join(home, "draft.json");
  const source = "docs/specs/calendar/";
  repo.write(source + "CLAUDE.md", "# Calendar\n");
  repo.write(source + "progress.md", "## Phases\n- [ ] Phase 1 — Dates → `phases/dates.md`\n");
  repo.write(source + "phases/dates.md", "## Deliverables\n- [ ] Gate: Release\n- [ ] Verify dates\n- [ ] Host\n");
  repo.write("docs/specs/site/CLAUDE.md", "# Site\n");
  repo.write("docs/specs/site/phases/one.md", "# One\n");
  repo.write("docs/specs/site/phases/two.md", "# Two\n");
  repo.commitAll("initial");
  repo.git("push", "origin", "main");
  writeFileSync(file, JSON.stringify({ phases: [
    { id: "1", title: "Site", outcome: "Available.", file: "phases/one.md", needs: [], tasks: ["Design"] },
    { id: "2", title: "Publish", outcome: "Ready.", file: "phases/two.md", needs: [], needsDeployed: ["calendar#1"], tasks: ["Send"] },
  ] }));
  expect(await planCommand(repo.dir, ["apply", "site", "--file", file], deps)).toContain("on the board");
  repo.commitAll("joined");
  repo.git("push", "origin", "main");
  return { file, source };
}

export async function ordinaryRevision(repo: WorkingCopy, reader: TestRepo, f: ReturnType<typeof packagedFixture>, deps: JoinDeps) {
  const { home, env, trap, invoke } = nativeUpdate(f);
  const { file, source } = await prepare(repo, home, deps);
  const request = "calendar --also site";
  expect((await invoke(request)).stdout).toContain('spec="calendar"');
  writeFileSync(file, JSON.stringify({ changes: [
    { moveRemainingTasks: { fromPhase: "1", toSpec: "site", toPhase: "1" } },
    { retirePhase: { phase: "1", replacedBy: "site#1", reason: "Combined" } },
  ] }));
  const args = ["plan", "revise", "calendar", "--file", file, "--also", "site"];
  const snapshot = () => [reader.git("--git-dir", reader.origin, "show-ref"), repo.git("status", "--porcelain"), readFileSync(join(repo.dir, source, "progress.md"))];
  const before = snapshot();
  const preview = await invoke(request, ...args);
  expect(snapshot()).toEqual(before);
  expect(preview.code, preview.stdout + preview.stderr).toBe(0);
  expect(JSON.parse(preview.stdout).readiness).toContain("site · Dead end");
  expect(JSON.parse(preview.stdout).affected).toHaveLength(3);
  writeFileSync(file, preview.stdout);
  for (const narrower of ["calendar", "calendar 1"]) {
    expect((await invoke(narrower, ...args, "--apply")).code).toBe(1);
    expect(snapshot()).toEqual(before);
  }
  const saved = await invoke(request, ...args, "--apply");
  expect(saved.stdout, saved.stderr).toContain("revision confirmed");
  reader.git("pull", "--ff-only", "origin", "main");
  const fresh = async (name: string) => JSON.parse(await planCommand(reader.dir, ["show", name, "--phase", "1", "--json"], deps));
  expect((await fresh("calendar")).history[0].replacedBy).toBe("site#1");
  const target = (await fresh("site")).phases[0];
  expect(target.tasks).toHaveLength(4);
  expect(target.tasks[1]).toMatchObject({ origin: "calendar#1:1.1", approval: "pending" });
  expect(target.incoming).toContain("Phase 2 needs-deployed 1");
  const site = await invoke("site", "plan", "show", "site", "--phase", "1", "--json");
  expect(JSON.parse(site.stdout).phases[0]).toEqual(target);
  const after = snapshot();
  for (const ifText of [undefined, "Earlier version"]) {
    writeFileSync(file, JSON.stringify({ planVersion: 2, changes: [
      { changeTask: { phase: "1", action: "edit", task: "1.1", text: "Rewrite", ifText } },
    ] }));
    const review = await f.cli(["--skill", join(f.root, "skills/spec-review/SKILL.md"), "--request", "site",
      "--revision", f.revision, "--", "plan", "revise", "site", "--file", file],
    { ...env, HOME: home, GIT_ALLOW_PROTOCOL: "file" });
    expect(review.stdout).toMatch(ifText ? /changed since review/ : /ifText/);
    expect(snapshot()).toEqual(after);
  }
  expect(existsSync(trap)).toBeFalse();
}
