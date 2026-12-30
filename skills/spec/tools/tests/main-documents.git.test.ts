import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { projectOf } from "../hub/project-id";
import { documentsAt } from "../mainline/main-documents";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";

let repo: TestRepo;
let home: ReturnType<typeof hubFolder>;
const shared = process.env.SPEC_HUB;
beforeAll(() => {
  repo = repoWithOrigin("spec-main-documents-");
  repo.write("docs/specs/a/CLAUDE.md", "# a — “quoted” →\n");
  repo.write("docs/specs/a/progress.md", "- [ ] One\n");
  repo.write("docs/specs/a/revision.json", "first");
  repo.write("docs/specs/a/research/wave.md", "big\n");
  repo.write("docs/specs/a/reviews/panel.md", "long review\n");
  repo.write("landing/docs/specs/b/CLAUDE.md", "# b\n");
  repo.write("landing/docs/specs/b/phases/phase-2/plan.md", "  $Format:%H$ — kept as it is\n\n");
  repo.write(".gitattributes", "landing/** export-subst\n");
  repo.write("src/app.ts", "code\n");
  repo.commitAll("specs");
});
afterAll(() => repo.cleanup());
beforeEach(() => { home = hubFolder(); process.env.SPEC_HUB = home.root; });
afterEach(() => { process.env.SPEC_HUB = shared; home[Symbol.dispose](); });

// The last round found main at `tip`.
function mainIs(tip: string) {
  const project = projectOf(repo.origin, join(repo.dir, ".git")).id;
  home.open().close = () => {};
  home.raw((db) => db.run("INSERT INTO synced (project, main_name, main_tip) VALUES (?, 'main', ?) ON CONFLICT (project) DO UPDATE SET main_tip = excluded.main_tip", [project, tip]));
}

function reading() {
  const asked: string[] = [];
  const runner: Runner = { run(argv, options) {
    const command = argv.find((each) => ["ls-tree", "diff-tree", "cat-file"].includes(each));
    if (command) asked.push(command);
    return isolatedRunner.run(argv, options);
  } };
  return { asked, runner, at: (commit: string, cwd = repo.dir) => valueOf(documentsAt(gitAt(cwd, runner), commit)) };
}

test("the documents of both spec roots come as they were committed, and a review is only known to be there", () => {
  const { at } = reading();
  const docs = at(repo.git("rev-parse", "HEAD"));
  const [a, b] = docs.specs();
  expect([a, b].map((spec) => [spec?.name, spec?.path])).toEqual([["a", "docs/specs/a"], ["b", "landing/docs/specs/b"]]);
  expect(a?.read("CLAUDE.md")).toBe("# a — “quoted” →\n");
  expect(b?.read("phases/phase-2/plan.md")).toBe("  $Format:%H$ — kept as it is\n\n");
  expect([a?.has("reviews"), b?.has("reviews"), a?.read("reviews/panel.md"), a?.has("research/wave.md")]).toEqual([true, false, undefined, false]);
  // From a subproject only its own specs count.
  expect(at(repo.git("rev-parse", "HEAD"), join(repo.dir, "landing")).specs().map(({ path }) => path)).toEqual(["docs/specs/b"]);
});

test("main's documents are read once per tip, and the next tip costs what is different in it", () => {
  const first = repo.git("rev-parse", "HEAD");
  mainIs(first);
  // Sessions of an older version still read this one.
  mkdirSync(join(repo.dir, ".git/spec-board/base/old"), { recursive: true });
  const { at, asked, runner } = reading();
  expect(at(first).read("docs/specs/a/revision.json")).toBe("first");
  expect(asked).toEqual(["ls-tree", "cat-file"]);
  expect(existsSync(join(repo.dir, ".git/spec-board/base/old"))).toBeTrue();
  at(first);
  expect(asked).toHaveLength(2);

  repo.git("mv", "docs/specs/a", "docs/specs/moved");
  repo.git("rm", "-qf", "docs/specs/moved/reviews/panel.md");
  repo.write("docs/specs/moved/progress.md", "- [x] One\n");
  repo.write("docs/specs/moved/revision.json", "second");
  repo.commitAll("moved");
  const second = repo.git("rev-parse", "HEAD");
  asked.length = 0;
  const expected = () => { const docs = at(second); return docs.specs().map(({ name, read, has }) => [name, read("progress.md"), has("reviews")]); };
  const moved = [["b", undefined, false], ["moved", "- [x] One\n", false]];
  // A commit that isn't main is worked out from what is kept, and leaves that alone.
  expect(expected()).toEqual(moved);
  expect(asked).not.toContain("ls-tree");
  asked.length = 0;
  at(first);
  expect(asked).toEqual([]);
  mainIs(second);
  expect(expected()).toEqual(moved);
  asked.length = 0;
  expect(expected()).toEqual(moved);
  expect(at(second).read("docs/specs/moved/revision.json")).toBe("second");
  expect(asked).toEqual([]);

  // Whoever needs only one spec gets the next tip as cheaply, and keeps it for everybody.
  repo.write("docs/specs/moved/progress.md", "- [ ] Again\n");
  repo.commitAll("again");
  const third = repo.git("rev-parse", "HEAD");
  mainIs(third);
  const scope = { names: new Set(["b"]), joined: () => () => true };
  const some = valueOf(documentsAt(gitAt(repo.dir, runner), third, scope));
  expect([some.read("docs/specs/moved/progress.md"), some.read("docs/specs/moved/CLAUDE.md"), some.read("landing/docs/specs/b/phases/phase-2/plan.md")]).toEqual([undefined, "# a — “quoted” →\n", "  $Format:%H$ — kept as it is\n\n"]);
  expect(asked).not.toContain("ls-tree");
  asked.length = 0;
  expect(at(third).read("docs/specs/moved/progress.md")).toBe("- [ ] Again\n");
  expect(asked).toEqual([]);
});

test("a local replacement hides nothing that was published", () => {
  const sha = repo.git("rev-parse", "HEAD");
  repo.git("replace", sha, repo.git("commit-tree", repo.git("hash-object", "-w", "-t", "tree", "/dev/null"), "-m", "nothing"));
  try {
    expect(reading().at(sha).specs()).toHaveLength(2);
  } finally {
    repo.git("replace", "-d", sha);
  }
});

test("links and text that can't be read exactly are refused, and what is kept stays", () => {
  const main = repo.git("rev-parse", "HEAD");
  mainIs(main);
  const { at, asked } = reading();
  at(main);
  const path = join(repo.dir, "landing/docs/specs/b/linked.md");
  symlinkSync("CLAUDE.md", path);
  repo.commitAll("linked note");
  mainIs(repo.git("rev-parse", "HEAD"));
  expect(() => at(repo.git("rev-parse", "HEAD"))).toThrow("cannot verify");
  rmSync(path);
  writeFileSync(path, Buffer.from([0xff, 0xfe]));
  repo.commitAll("invalid UTF-8");
  expect(() => at(repo.git("rev-parse", "HEAD"))).toThrow("cannot verify");
  asked.length = 0;
  at(main);
  expect(asked).toEqual([]);
});
