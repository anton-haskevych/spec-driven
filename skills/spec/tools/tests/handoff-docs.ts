import { expect } from "bun:test";
import type { Git } from "../core/git";
import { handoffDocsProblem } from "../publish/handoff-docs";
import type { TestRepo } from "./git-repo";

export function replayDocs(repo: TestRepo, git: Git) {
  const paths = Array.from({ length: 6 }, (_, i) => "docs/specs/a/" + i + ".md");
  const body = (first: string, last: string) => first + "\n1\n2\n3\n4\n5\n" + last + "\n";
  repo.git("checkout", "-qb", "replay-base");
  for (const path of paths) repo.write(path, body("old", "end"));
  repo.commitAll("base");
  const base = repo.git("rev-parse", "HEAD");
  repo.git("checkout", "-qb", "worker");
  for (const path of paths.slice(1)) repo.write(path, body("work", "end"));
  repo.git("rm", "-q", paths[0]!);
  repo.write("src/app.ts", "unrelated");
  repo.commitAll("docs(spec): snapshot incidental subject");
  const head = repo.git("rev-parse", "HEAD");
  repo.git("checkout", "-q", "replay-base");
  for (const [i, path] of paths.slice(1).entries()) repo.write(path, body("work", i < 2 ? "extra" : "end"));
  repo.commitAll("missing deletion");
  const missing = repo.git("rev-parse", "HEAD");
  repo.git("rm", "-q", paths[0]!);
  repo.commitAll("complete");
  const main = repo.git("rev-parse", "HEAD");
  repo.write(paths[1]!, body("conflict", "extra"));
  repo.commitAll("conflict");
  const conflict = repo.git("rev-parse", "HEAD");
  repo.git("checkout", "-q", "worker");
  const refs = repo.git("show-ref");
  expect(handoffDocsProblem(git, "a", base, head, main)).toBeUndefined();
  for (const dest of [missing, conflict, base]) expect(handoffDocsProblem(git, "a", base, head, dest)).toBeTruthy();
  expect(handoffDocsProblem(git, "a", main, head, main)).toBeTruthy();
  expect(repo.git("show-ref")).toBe(refs);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(repo.git("rev-parse", "HEAD")).toBe(head);
}
