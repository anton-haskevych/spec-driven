import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";

export const spec = "competition-directory-enrichment";
export const dir = "docs/specs/" + spec;

export async function checkUnknownOwner(repo: TestRepo, draft: string, phase: string,
  apply: () => Promise<{ code: number; out: string }>) {
  const name = spec + "#1.json";
  const claim = join(repo.dir, ".git/spec-board/claims", name);
  mkdirSync(join(repo.dir, ".git/spec-board/claims"), { recursive: true });
  writeFileSync(claim, JSON.stringify({ schemaVersion: 1, spec, phase: "1", ref: null }), { flag: "wx" });
  const state = () => ({
    files: [claim, draft, ...["CLAUDE.md", "product-brief.md", phase].map(file => join(repo.dir, dir, file))]
      .map(file => readFileSync(file)),
    index: repo.git("ls-files", "--stage"),
    origin: repo.git("--git-dir", repo.origin, "show-ref"),
  });
  const before = state();
  const refused = await apply();
  expect(refused.code, refused.out).toBe(1);
  expect(refused.out).toContain(name);
  expect(state()).toEqual(before);
  expect(existsSync(join(repo.dir, dir, "progress.md"))).toBeFalse();
  unlinkSync(claim);
}

export async function sendPlan(repo: TestRepo, stage: (...args: string[]) => Promise<string>) {
  repo.git("add", "--", dir);
  repo.git("commit", "-m", "Save planning docs", "--", dir);
  expect(await stage("publish-docs", spec)).toContain("the push published the docs");
  expect(repo.git("diff", "--cached", "--name-only")).toBe("unrelated.txt");
}
