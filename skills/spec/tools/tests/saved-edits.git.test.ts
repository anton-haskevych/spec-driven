import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { readSavedCopy, savedRef } from "../sessions/saved-copy";
import { readCopies } from "../sync/read-copies";
import { restoreCopy } from "../sync/restore-edits";
import { whereaboutsOf } from "../sync/left-copies";
import { whyItStays } from "../sync/outgoing-commits";
import { forgetCopy, lookAtFolder, saveCopy } from "../sync/saved-edits";
import { folderId } from "../workspaces/folder-id";
import { valueOf } from "./hub-fixture";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const BRANCH = "feat/tags", KEY = ["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join("");
let repo: TestRepo;
const git = () => gitAt(repo.dir, isolatedRunner);
const who = () => ({ person: "Taras", host: "tmac", session: "s1", cwd: repo.dir, branch: BRANCH, at: "2026-12-16T18:40:00.000Z" });
const place = () => ({ spec: "tags", phase: "4" });
const ref = () => savedRef(place(), who());
const save = (last?: Parameters<typeof saveCopy>[1]["last"], after?: string) => saveCopy(git(), { ...place(), by: who(), ...(last && { last }), ...(after && { after }) });
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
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
  expect(lookAtFolder(git())).toMatchObject({ ok: true, value: { ahead: 3, held: { what: expect.stringContaining("has") } } });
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
  expect(save(), "nobody looked at what is there yet").toEqual({ kind: "elsewhere", ref: ref(), sha: first.sha });
  const second = saved(save(first));
  expect(second.at("src/new.ts").stdout).toBe("two\n");
  expect(savedRef(place(), { ...who(), person: "Anton" })).not.toBe(ref());
  expect(savedRef(place(), { ...who(), cwd: "/elsewhere" })).not.toBe(ref());
  expect(savedRef(place(), { ...who(), made: "another folder" })).not.toBe(ref());
  rmSync(join(repo.dir, "src/new.ts"));
  expect(save(second).kind).toBe("nothing");
  expect(forgetCopy(git(), first), "a newer one is there").toEqual({ kind: "elsewhere", ref: ref(), sha: second.sha });
  expect(forgetCopy(git(), second).kind).toBe("pushed");
  expect(repo.git("ls-remote", "origin", "refs/spec-saved/*")).toBe("");
});

test("a key is found in whatever Git takes for binary, and what nobody can read stays here", () => {
  repo.write(".gitattributes", "*.lock -diff\n*.gen binary\n");
  repo.write("a.lock", `${KEY}\n`);
  repo.write("b.gen", `${KEY}\n`);
  repo.write("fine.gen", "generated\n");
  writeFileSync(join(repo.dir, "nul.dat"), `x\0${KEY}\n`);
  writeFileSync(join(repo.dir, "wide.txt"), Buffer.from(`\uFEFFkey ${KEY}`, "utf16le"));
  writeFileSync(join(repo.dir, "logo.png"), PNG);
  const copy = saved();
  expect(repo.git("ls-tree", "-r", "--name-only", copy.sha).split("\n").filter((path) => !path.startsWith("src/"))).toEqual([".gitattributes", ".gitignore", "fine.gen"]);
  expect(copy.leftOut.map(({ path, kind }) => [path, kind])).toEqual([["a.lock", "an AWS key"], ["b.gen", "an AWS key"], ["logo.png", undefined], ["nul.dat", "an AWS key"], ["wide.txt", undefined]]);
  expect(copy.said.leftOut.map(({ why }) => why), "everybody can read this").not.toContainEqual(expect.stringContaining("AWS"));

  // Somebody decided about a picture that is in a commit.
  repo.git("reset", "-q", "--hard");
  repo.git("clean", "-fdq");
  writeFileSync(join(repo.dir, "logo.png"), PNG);
  repo.commitAll("a logo");
  repo.write("src/new.ts", "new\n");
  const next = saved(save(copy));
  expect([next.leftOut, next.said.files, next.said.commits]).toEqual([[], 1, 1]);
});

test("a commit stays when any part of it may hold a key, by what origin has and not by what another remote has", () => {
  const stays = () => whyItStays(git(), repo.git("rev-parse", "HEAD"))?.what, again = () => repo.git("reset", "-q", "--hard", base);
  const elsewhere = join(repo.root, "private.git");
  repo.git("init", "-q", "--bare", elsewhere);
  repo.git("remote", "add", "private", elsewhere);
  repo.write("src/config.ts", `const key = "${KEY}";\n`);
  repo.commitAll("for us only");
  repo.git("push", "-q", "private", BRANCH);
  repo.write("src/new.ts", "new\n");
  expect(lookAtFolder(git())).toMatchObject({ ok: true, value: { ahead: 1, held: { what: expect.stringContaining("src/config.ts") } } });
  expect(reachable(saved().sha)).not.toContain(KEY);
  repo.git("remote", "remove", "private");
  again();

  repo.git("commit", "-q", "--allow-empty", "-m", `Deploy with ${KEY}`);
  expect(stays()).toContain("has its message, which holds what looks like an AWS key");
  again();
  // A NUL after a carriage return is not the start of the next commit.
  writeFileSync(join(repo.dir, "src/odd.gen"), `a\r\0b\n${KEY}\n`);
  repo.commitAll("odd");
  expect(stays()).toContain("src/odd.gen");
  again();
  repo.git("config", "log.showRoot", "false");
  repo.git("checkout", "-q", "--orphan", "fresh");
  repo.write("src/config.ts", `const key = "${KEY}";\n`);
  repo.commitAll("first");
  expect(stays()).toContain("src/config.ts");
  repo.git("config", "--unset", "log.showRoot");
  expect(whyItStays(git(), "f".repeat(40))?.what, "nobody can tell").toContain("could not be checked for keys");
});

test("a commit with a Git LFS file waits for a push with hooks, and the copy has the rest", () => {
  const pointer = (digit: string) => `version https://git-lfs.github.com/spec/v1\noid sha256:${digit.repeat(64)}\nsize 9\n`;
  repo.write("a.psd", pointer("1"));
  repo.write("docs/lfs.md", `It writes\n\n${pointer("2")}`);
  repo.commitAll("a design");
  repo.git("push", "-q", "origin", BRANCH);
  repo.write("a.psd", pointer("3"));
  repo.write("src/new.ts", "new\n");
  repo.commitAll("a better one");
  const head = repo.git("rev-parse", "HEAD"), copy = saved();
  expect([whyItStays(git(), head), whyItStays(git(), head, { runsHooks: true })]).toEqual([{ what: `${head.slice(0, 7)} has a.psd, which is kept by Git LFS`, wayOut: expect.stringContaining("spec.ts push") }, undefined]);
  expect(reachable(copy.sha)).not.toContain("3".repeat(64));
  expect([copy.at("src/new.ts").stdout, copy.said.leftOut]).toEqual(["new\n", [{ path: "a.psd", why: "is kept by Git LFS" }]]);
  repo.git("push", "-qf", "origin", `${base}:refs/heads/${BRANCH}`);
});

test("a copy is accounted for only by a version that was committed here, or by one that is still being edited", () => {
  const start = () => {
    repo.git("reset", "-q", "--hard", base);
    repo.write("src/both.ts", "an edit\n");
    repo.write("src/edited.ts", "an edit\n");
    return saved(save(undefined, repo.git("rev-parse", "HEAD") + Math.random()));
  };
  const lost = ({ sha }: { sha: string }) => valueOf(whereaboutsOf(git(), sha, valueOf(lookAtFolder(git())).edited)).lost;
  const both = ["src/both.ts", "src/edited.ts"], later = (message: string, paths = ["-A"]) => {
    add(...paths);
    // The folder's log counts in seconds.
    process.env.GIT_COMMITTER_DATE = `@${Math.floor(Date.now() / 1000) + 5} +0000`;
    repo.git("commit", "-q", "-m", message);
    delete process.env.GIT_COMMITTER_DATE;
  };

  // Somebody else changed the same file, and it came with a merge.
  let copy = start();
  repo.git("reset", "-q", "--hard");
  const theirs = repo.git("commit-tree", "-p", base, "-m", "theirs", (() => { repo.write("src/both.ts", "theirs\n"); add("src/both.ts"); return repo.git("write-tree"); })());
  repo.git("reset", "-q", "--hard");
  repo.git("merge", "-q", theirs);
  expect(lost(copy)).toEqual(both);
  // A rebase that brings an older commit of one's own, and a new message for it, are no proof either.
  repo.git("reset", "-q", "--hard", base);
  repo.write("src/both.ts", "older\n");
  repo.commitAll("older");
  repo.write("src/both.ts", "older, edited\n");
  copy = saved(save(undefined, "rebase"));
  repo.git("reset", "-q", "--hard");
  repo.git("commit", "-q", "--amend", "-m", "older, in other words");
  repo.git("rebase", "-q", "--force-rebase", base);
  expect(lost(copy)).toEqual(["src/both.ts"]);

  copy = start();
  expect(lost(copy), "nothing happened yet").toEqual([]);
  repo.write("src/both.ts", "a better one\n");
  later("newer");
  expect(lost(copy), "committed as it was, and in a newer version").toEqual([]);
  copy = start();
  later("one of two", ["src/both.ts"]);
  repo.git("checkout", "--", "src/edited.ts");
  expect(lost(copy)).toEqual(["src/edited.ts"]);
  copy = start();
  later("committed");
  repo.git("reset", "-q", "--hard", base);
  expect(lost(copy), "the commit was thrown away").toEqual(both);
});

test("a folder that is made again at the same path is another one, and a repack doesn't change it", () => {
  const folder = repo.addWorktree("again", "again-branch"), first = folderId(folder.dir);
  isolatedRunner.run(["git", "gc", "-q"], { cwd: folder.dir });
  expect(folderId(folder.dir)).toBe(first!);
  rmSync(folder.dir, { recursive: true });
  expect(folderId(folder.dir)).toBeUndefined();
  repo.git("worktree", "add", "-q", "--force", folder.dir, "again-branch");
  expect([folderId(folder.dir) === first, typeof folderId(folder.dir)]).toEqual([false, "string"]);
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

test.each([["rebase", "--abort"], ["merge", "--abort"]] as const)("edits that Git put aside for a %s stay in the copy from before it", (does, abort) => {
  repo.write("src/edited.ts", "ours\n");
  repo.commitAll("ours");
  repo.git("checkout", "-q", "main");
  repo.write("src/edited.ts", "main's\n");
  repo.commitAll("on main");
  repo.git("checkout", "-q", BRANCH);
  repo.write("src/both.ts", "nobody committed this\n");
  const copy = saved();
  expect(isolatedRunner.run(["git", does, "--autostash", "main"], { cwd: repo.dir }).code).not.toBe(0);
  expect(readFileSync(join(repo.dir, "src/both.ts"), "utf8"), "the folder doesn't show them").toBe("both\n");
  expect(save(copy)).toEqual({ kind: "failed", reason: expect.stringContaining(`put your edits aside for a ${does}`) });
  expect(repo.git("ls-remote", "origin", "refs/spec-saved/*")).toBe(`${copy.sha}\t${ref()}`);
  repo.git(does, abort);
  expect(save(copy).kind, "they are back").toBe("same");
});

// Somebody else's folder, on the branch as the remote has it.
function other(name: string) {
  const folder = repo.clone(name);
  folder.git("checkout", "-q", BRANCH);
  return { ...folder, restore: (sha: string) => {
    const on = (dir: string) => gitAt(dir, isolatedRunner), [copy] = valueOf(readCopies(on(folder.dir), [{ phase: "4", sha }]));
    return valueOf(restoreCopy({ git: on(folder.dir), folder: folder.dir, gitAt: on, copy: copy! }));
  } };
}

test("a restore that was killed in the middle of its files is gone on with, here and in a folder of its own", () => {
  repo.write(".gitattributes", "src/m* filter=stops\n");
  repo.commitAll("waits");
  const names = ["a", "k", "m", "x", "z"];
  for (const name of names) repo.write(`src/${name}.ts`, `new ${name}\n`);
  const { sha } = saved(), files = (dir: string) => names.filter((name) => existsSync(join(dir, `src/${name}.ts`)));

  for (const isBusy of [false, true]) {
    const folder = other(`killed-${isBusy}`), once = join(folder.dir, ".git/once");
    // Kills the Git that writes the files, as when the computer goes down.
    folder.git("config", "filter.stops.smudge", `if [ -e '${once}' ]; then cat; else touch '${once}'; kill -9 $PPID; fi`);
    folder.git("config", "filter.stops.clean", "cat");
    if (isBusy) folder.write("mine.txt", "mine\n");
    expect(() => folder.restore(sha), "it doesn't say that it worked").toThrow();
    expect(existsSync(once)).toBe(true);
    const done = folder.restore(sha);
    expect([files(done.folder), done.files]).toEqual([names, 5]);
    expect(done.folder === folder.dir).toBe(!isBusy);
    expect(folder.restore(sha), "once more changes nothing").toEqual(done);
    // Its index is free for whoever works there.
    expect(isolatedRunner.run(["git", "add", "-A"], { cwd: done.folder }).code).toBe(0);
  }
});

test("a restored copy is there as edits on top of its commits, and nothing in the folder is overwritten", () => {
  repo.write("src/edited.ts", "committed\n");
  repo.commitAll("waits");
  repo.write("src/both.ts", "an edit\n");
  repo.write("notes/new.md", "new\n");
  rmSync(join(repo.dir, "src/deleted.ts"));
  const { sha } = saved(), head = repo.git("rev-parse", "HEAD"), edits = [" M src/both.ts", " D src/deleted.ts", "?? notes/"];
  const status = (dir: string) => isolatedRunner.run(["git", "status", "--porcelain"], { cwd: dir }).stdout.trimEnd().split("\n");

  const clean = other("clean");
  expect(clean.restore(sha)).toEqual({ folder: clean.dir, files: 3 });
  expect([clean.git("rev-parse", "HEAD"), clean.git("symbolic-ref", "--short", "HEAD"), status(clean.dir)]).toEqual([head, BRANCH, edits]);

  // Its own commit is no obstacle, an edit, an ignored file at the same place and a conflict are.
  const ahead = other("ahead");
  ahead.write("src/ahead.ts", "x\n");
  ahead.commitAll("ahead");
  const own = ahead.git("rev-parse", "HEAD");
  expect(ahead.restore(sha)).toEqual({ folder: ahead.dir, files: 4 });
  expect([ahead.git("rev-parse", "HEAD"), status(ahead.dir)]).toEqual([own, [" M src/both.ts", " D src/deleted.ts", " M src/edited.ts", "?? notes/"]]);

  for (const [name, path, why, commits] of [["edited", "src/staged.ts", "edits of its own", false], ["ignored", "notes", "notes is here already", false], ["conflict", "src/both.ts", "conflicts with this folder in src/both.ts", true]] as const) {
    const folder = other(name);
    if (name === "ignored") folder.write(".git/info/exclude", "notes\n");
    folder.write(path, "mine\n");
    if (commits) folder.commitAll("mine");
    const was = [folder.git("rev-parse", "HEAD"), ...status(folder.dir)], restored = folder.restore(sha);
    expect(restored, name).toMatchObject({ folder: `${folder.dir}-edits-${sha.slice(0, 7)}`, why: expect.stringContaining(why) });
    expect([folder.git("rev-parse", "HEAD"), ...status(folder.dir)], name).toEqual(was);
    expect(readFileSync(join(folder.dir, path), "utf8")).toBe("mine\n");
    expect([isolatedRunner.run(["git", "rev-parse", "HEAD"], { cwd: restored.folder }).stdout.trim(), status(restored.folder).slice(0, 2), readFileSync(join(restored.folder, "notes/new.md"), "utf8")], name).toEqual([head, edits.slice(0, 2), "new\n"]);
  }
}, 30_000);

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

test("a journal, a password, a key in a name and the settings of a stage stay here, and the message says nothing of a journal or a key", () => {
  repo.write("docs/journals/old.md", "known\n");
  repo.commitAll("a journal somebody published");
  repo.git("push", "-q", "origin", "HEAD:main");
  repo.write("docs/journals/old.md", "known, and what a customer said\n");
  repo.write("docs/journals/new.md", "what a customer said\n");
  add("docs/journals/new.md");
  expect([save().kind, repo.git("ls-remote", "origin", "refs/spec-saved/*")], "a journal alone is nothing to copy").toEqual(["nothing", ""]);
  expect(valueOf(lookAtFolder(git()))).toMatchObject({ edited: [], journals: ["docs/journals/new.md", "docs/journals/old.md"] });

  repo.write("src/edited.ts", "edited, changed\n");
  repo.write("config/application-prod.yml", "password: abc\n");
  repo.write(".env.test", "A=1\n");
  repo.write(`${KEY}/a.txt`, "fine\n");
  const copy = saved();
  expect(repo.git("diff-tree", "-r", "--name-only", "HEAD", copy.sha)).toBe("src/edited.ts");
  expect(copy.at("docs/journals/old.md").stdout).toBe("known\n");
  expect(copy.leftOut.map(({ path }) => path).sort()).toEqual([".env.test", `${KEY}/a.txt`, "config/application-prod.yml"]);
  for (const word of [KEY, "journals"]) expect(repo.git("log", "-1", "--format=%B", copy.sha)).not.toContain(word);
  expect(reachable(copy.sha)).not.toMatch(/customer|password: abc/);
});
