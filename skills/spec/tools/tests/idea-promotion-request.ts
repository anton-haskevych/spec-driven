import { expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "../core/frontmatter";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { brief, dir, slug } from "./planning-fixture";
import { capture, planningSession } from "./planning-live-cases";

const words = "  Keep both  discounts.\r\n\tShow zero  \n\r";
const idea = { ...capture, request: "idea " + words };
const prep = { action: "prep", brief } as const;
const { open, closed } = ideaPaths(slug);

export async function promoteRequestedIdea(repo: TestRepo, pilot: WorkingCopy) {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  const original = repo.git("rev-parse", "HEAD");
  const { pkg, sessions, next, pending, invoke, turns, head, refs } = planningSession(repo, pilot);
  try {
    const read = (file: string) => readFileSync(join(pkg.cwd, file), "utf8");
    const before = refs();
    for (const request of ["idea drop " + slug + " duplicate", "idea that"]) {
      next(request);
      expect(await invoke({ ...idea, request })).toMatchObject({ code: 1, error: expect.stringContaining("?") });
      expect(head()).toBe(original);
    }
    const earlier = turns.length;
    next(idea.request);
    const start = head();
    expect((await invoke({ ...idea, stage: "question" })).code).toBe(1);
    expect(head()).toBe(start);
    await pending(idea);
    expect(head()).not.toBe(start);
    expect(turns).toHaveLength(earlier + 1);
    expect(pilot.git("rev-parse", "HEAD^")).toBe(start);
    expect(pilot.git("diff", "--name-only", start)).toBe(open);
    expect(existsSync(join(pkg.cwd, dir))).toBeFalse();
    expect((await invoke(prep)).code).toBe(1);
    expect((await invoke({ ...idea, title: "Changed" })).code).toBe(1);
    const captured = head();
    const recovered = await pending(idea);
    expect(recovered).toContain(captured);
    expect(recovered).not.toContain("Approve");
    expect(head()).toBe(captured);
    const saved = read(open);
    expect(parseFrontmatter(saved)).toMatchObject({ kind: "ok", body: words + "\n" });
    next("prep " + slug);
    const captureTurn = turns[earlier]!;
    const id = captureTurn.id;
    captureTurn.id = "changed";
    expect(await invoke(prep)).toMatchObject({ code: 1, error: expect.stringContaining("saved idea") });
    expect(head()).toBe(captured);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(read(open)).toBe(saved);
    captureTurn.id = id;
    const confirm = await pending(prep);
    expect(pilot.git("rev-parse", "HEAD^")).toBe(captured);
    expect(existsSync(join(pkg.cwd, open))).toBeFalse();
    expect(parseFrontmatter(read(closed))).toMatchObject({ kind: "ok", body: words + "\n" });
    const product = brief + "\n\n## Original idea\n\n" + words + "\n";
    expect(read(dir + "/product-brief.md")).toBe(product);
    expect(confirm).toContain(product);
    expect((await invoke(prep)).code).toBe(1);
    expect((await invoke({ action: "research" })).code).toBe(1);
    expect(confirm).not.toMatch(/Approve research|session [a-f0-9]{16}/);
    expect(turns).toHaveLength(earlier + 2);
    expect(repo.git("rev-parse", "HEAD")).toBe(original);
    expect(refs()).toBe(before);
    for (const copy of [repo, pilot]) expect(copy.git("status", "--porcelain")).toBe("");
    expect(existsSync(join(pkg.cwd, ".git/spec-board"))).toBeFalse();
    expect(sessions.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list"]));
    expect(pkg.catalog.methods).toEqual(new Set(["plugin/installed", "skills/list"]));
  } finally {
    sessions.stop();
    pkg.catalog.stop();
  }
}
