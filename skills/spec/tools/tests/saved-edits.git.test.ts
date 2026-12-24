import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { readSavedCopy, savedRef } from "../sessions/saved-copy";
import { forgetCopy, lookAtFolder, saveCopy } from "../sync/saved-edits";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const BRANCH = "feat/tags", KEY = ["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join("");
let repo: TestRepo;
const git = () => gitAt(repo.dir, isolatedRunner);
const who = () => ({ person: "Taras", host: "tmac", session: "s1", cwd: repo.dir, branch: BRANCH, at: "2026-12-16T18:40:00.000Z" });
const place = () => ({ spec: "tags", phase: "4" });
const ref = () => savedRef(place(), who());
const save = (last?: Parameters<typeof saveCopy>[1]["last"]) => saveCopy(git(), { ...place(), by: who(), ...(last && { last }) });
const saved = (outcome = save()) => {
  if (outcome.kind !== "saved") throw Error(JSON.stringify(outcome));
  const said = readSavedCopy(repo.git("log", "-1", "--format=%B", outcome.copy.sha));
  return { ...outcome.copy, said: said!, at: (path: string) => isolatedRunner.run(["git", "show", `${outcome.copy.sha}:${path}`], { cwd: repo.dir }) };
};
const add = (...args: string[]) => repo.git("add", "-f", ...args);
// Every version of every file that whoever fetches the copy gets.
const reachable = (sha: string) => repo.git("log", "-p", "-m", "--root", "--format=%B", sha);

let base: string;
beforeAll(() => {
  repo = repoWithOrigin("spec-saved-edits-");
  repo.write(".gitignore", "ignored/\n.env.local\n");
  for (const name of ["staged", "both", "edited", "deleted", "moved"]) repo.write(`src/${name}.ts`, `${name}\n`);
  repo.commitAll("base");
  base = repo.git("rev-parse", "HEAD");
  repo.git("push", "-q", "origin", "main", `main:${BRANCH}`);
});
afterAll(() => repo.cleanup());

// Each test starts with a clean folder and a remote that has the base and no copy.
beforeEach(() => {
  repo.git("reset", "-q", "--hard");
  repo.git("clean", "-ffdxq");
  repo.git("checkout", "-q", "-B", "main", base);
  repo.git("checkout", "-q", "-B", BRANCH, base);
  for (const line of repo.git("ls-remote", "origin", "refs/spec-saved/*").split("\n").filter(Boolean)) repo.git("push", "-q", "origin", `:${line.split("\t")[1]}`);
  repo.git("push", "-qf", "origin", `${base}:refs/heads/main`);
});

test("a copy has the folder as it is, without secrets and huge files, and the folder never notices", () => {
  repo.write("src/staged.ts", "staged, changed\n");
  repo.write("src/both.ts", "once\n");
  add("src/staged.ts", "src/both.ts");
  repo.write("src/both.ts", "twice\n");
  repo.write("src/edited.ts", "edited, changed\n");
  rmSync(join(repo.dir, "src/deleted.ts"));
  repo.git("mv", "src/moved.ts", "src/arrived é.ts");
  repo.write("src/new.ts", "new\n");
  repo.write("ignored/cache", "x\n");
  repo.write("ignored/forced", "x\n");
  repo.write(".env", "A=1\n");
  add(".env", "ignored/forced");
  repo.write("src/config.ts", `const key = "${KEY}";\n`);
  repo.write('src/"odd"\t.ts', `const key = "${KEY}";\n`);
  repo.write("video.bin", "x".repeat(21 * 1024 * 1024));
  mkdirSync(join(repo.dir, "nested"));
  repo.git("init", "-q", "nested");
  repo.write("src/locked.ts", "nobody reads this\n");
  chmodSync(join(repo.dir, "src/locked.ts"), 0);

  const index = join(repo.dir, ".git/index");
  const before = () => [readFileSync(index).toString("base64"), statSync(index).mtimeMs, repo.git("rev-parse", "HEAD"), repo.git("symbolic-ref", "HEAD"), repo.git("for-each-ref"), repo.git("--no-optional-locks", "status", "--porcelain")];
  const was = before(), copy = saved();
  expect(before()).toEqual(was);

  const has = repo.git("-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", copy.sha).split("\n");
  expect(has).toEqual([".gitignore", "src/arrived é.ts", "src/both.ts", "src/edited.ts", "src/new.ts", "src/staged.ts"]);
  expect(["staged", "both", "edited"].map((name) => copy.at(`src/${name}.ts`).stdout)).toEqual(["staged, changed\n", "twice\n", "edited, changed\n"]);
  expect(copy.said).toMatchObject({ person: "Taras", host: "tmac", branch: BRANCH, at: who().at, files: 7, commits: 0 });
  expect(copy.said.leftOut.map(({ path }) => path).sort()).toEqual([".env", "ignored/forced", "nested/", 'src/"odd" .ts', "src/config.ts", "src/locked.ts", "video.bin"]);
  expect(repo.git("ls-remote", "origin", "refs/spec-saved/*")).toBe(`${copy.sha}\t${ref()}`);
  expect(reachable(copy.sha)).not.toContain(KEY);
  chmodSync(join(repo.dir, "src/locked.ts"), 0o600);
});

test("commits that wait travel with the copy, unless one of them holds a key: then only the work does", () => {
  repo.write("src/edited.ts", "first commit\n");
  repo.commitAll("waits");
  const one = saved();
  expect([repo.git("rev-parse", `${one.sha}^`), one.said.commits, one.said.files]).toEqual([repo.git("rev-parse", "HEAD"), 1, 0]);

  repo.write("src/config.ts", `const key = "${KEY}";\n`);
  repo.write(".env", "A=1\n");
  add(".env");
  repo.commitAll("oops");
  repo.write("src/config.ts", "const key = env.KEY;\n");
  repo.commitAll("taken out again");
  expect(lookAtFolder(git())).toMatchObject({ ok: true, value: { ahead: 3, secret: { path: expect.any(String) } } });
  const other = saved(save(one));
  expect(reachable(other.sha)).not.toContain(KEY);
  expect(repo.git("rev-parse", `${other.sha}^`)).toBe(repo.git("rev-parse", "origin/main"));
  expect([other.at("src/config.ts").stdout, other.at(".env").code, other.said.commits]).toEqual(["const key = env.KEY;\n", 128, 0]);
  expect(other.said.leftOut.map(({ path }) => path)).toEqual([".env"]);
});

test("the same work is not sent twice, newer work replaces the own copy only, and it goes when the folder is clean", () => {
  repo.write("src/new.ts", "one\n");
  const first = saved();
  expect(save(first).kind).toBe("same");
  repo.write("src/new.ts", "two\n");
  // The hub was rebuilt and doesn't know what it sent.
  const second = saved(save());
  expect(second.at("src/new.ts").stdout).toBe("two\n");
  expect(savedRef(place(), { ...who(), person: "Anton" })).not.toBe(ref());
  expect(savedRef(place(), { ...who(), cwd: "/elsewhere" })).not.toBe(ref());
  rmSync(join(repo.dir, "src/new.ts"));
  expect(save(second).kind).toBe("nothing");
  expect(forgetCopy(git(), ref(), second.sha).kind).toBe("pushed");
  expect(repo.git("ls-remote", "origin", "refs/spec-saved/*")).toBe("");
});

test("in the middle of a merge the copy keeps the other side and says so", () => {
  repo.git("checkout", "-q", "main");
  repo.write("src/edited.ts", "main's\n");
  repo.commitAll("on main");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", BRANCH);
  repo.write("src/edited.ts", "ours\n");
  repo.commitAll("ours");
  isolatedRunner.run(["git", "merge", "-q", "main"], { cwd: repo.dir });
  const copy = saved();
  expect(copy.said.during).toBe("merge");
  expect(repo.git("rev-parse", `${copy.sha}^1`, `${copy.sha}^2`).split("\n")).toEqual([repo.git("rev-parse", "HEAD"), repo.git("rev-parse", "main")]);
  expect(copy.at("src/edited.ts").stdout).toContain("<<<<<<<");
});

test("a server that turns the copy down is an answer, a missing one is not", () => {
  repo.write("src/new.ts", "one\n");
  writeFileSync(join(repo.origin, "hooks/pre-receive"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(repo.origin, "hooks/pre-receive"), 0o755);
  expect(save()).toMatchObject({ kind: "declined" });
  rmSync(join(repo.origin, "hooks/pre-receive"));
  repo.git("remote", "set-url", "origin", join(repo.root, "gone.git"));
  expect(save()).toMatchObject({ kind: "offline" });
  repo.git("remote", "set-url", "origin", repo.origin);
});
