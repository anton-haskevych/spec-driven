import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RECORD_REF } from "../record/layout";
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

export async function sendPlan(repo: TestRepo, stage: (...args: string[]) => Promise<string>, path?: string) {
  repo.git("add", "--", dir);
  repo.git("commit", "-m", "Save planning docs", "--", dir);
  const publish = async () => expect(await stage("publish-docs", spec)).toContain("the push published the docs");
  if (path) await checkSave(repo, path, publish);
  else await publish();
  expect(repo.git("diff", "--cached", "--name-only")).toBe("unrelated.txt");
}

async function checkSave(repo: TestRepo, path: string, publish: () => Promise<unknown>) {
  const git = Bun.which("git", { PATH: path })!;
  const shim = join(repo.root, "git");
  const attempts = join(repo.root, "attempts");
  const board = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
  const index = () => repo.git("ls-files", "--stage", "--", "unrelated.txt");
  const before = { board: board(), index: index(), commit: repo.git("rev-parse", "HEAD") };
  writeFileSync(shim, `#!/bin/sh
if [ "$1" = push ]; then
  case "$*" in
    *"origin HEAD:refs/heads/main") echo main ;;
    *) echo unexpected ;;
  esac >>"${attempts}"
fi
exec "${git}" "$@"
`, { mode: 0o755, flag: "wx" });
  try {
    await publish();
    expect(readFileSync(attempts, "utf8")).toBe("main\n");
    expect(board()).toBe(before.board);
    expect(index()).toBe(before.index);
    const main = repo.git("--git-dir", repo.origin, "rev-parse", "refs/heads/main");
    expect(main).toBe(repo.git("rev-parse", "HEAD"));
    repo.git("merge-base", "--is-ancestor", before.commit, main);
  } finally {
    unlinkSync(shim);
  }
}
