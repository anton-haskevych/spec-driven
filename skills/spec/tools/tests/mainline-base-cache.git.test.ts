import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { BASE_LAYOUT, baseCache, moveIntoPlace, pruneBases } from "../mainline/base-cache";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

describe("moveIntoPlace", () => {
  test("a second extract of the same sha keeps the first one and drops its own copy", () => {
    const root = mkdtempSync(join(tmpdir(), "spec-base-move-"));
    const [winner, loser] = [join(root, "winner"), join(root, "loser")];
    for (const dir of [winner, loser]) mkdirSync(dir);
    writeFileSync(join(winner, "first"), "");
    writeFileSync(join(loser, "second"), "");
    const target = join(root, "sha");

    moveIntoPlace(winner, target);
    moveIntoPlace(loser, target);

    expect(readdirSync(target)).toEqual(["first"]);
    expect(existsSync(loser)).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });
});

describe("pruneBases", () => {
  test("keeps the newest folders by mtime and never touches in-progress temp folders", () => {
    const root = mkdtempSync(join(tmpdir(), "spec-base-prune-"));
    ["old", "mid", "new", ".tmp-x"].forEach((name, index) => {
      mkdirSync(join(root, name));
      const time = new Date(Date.UTC(2026, 9, 1, index));
      utimesSync(join(root, name), time, time);
    });

    pruneBases(root, 2);

    expect(readdirSync(root).toSorted()).toEqual([".tmp-x", "mid", "new"]);
    rmSync(root, { recursive: true, force: true });
  });
});

describe("baseCache (real git)", () => {
  let repo: TestRepo;
  let sha: string;
  let commonDir: string;

  beforeAll(() => {
    repo = repoWithOrigin("spec-base-cache-");
    repo.write("docs/specs/a/CLAUDE.md", "---\nstatus: active\n---\n# a — “quoted” →\n");
    repo.write("docs/specs/a/progress.md", "- [ ] Phase 1 — One → `../b-notes.md`\n");
    repo.write("docs/specs/a/pr-opening.md", "# PR\n");
    repo.write("docs/specs/a/phases/phase-1-one.md", "---\nneeds: []\n---\n");
    repo.write("docs/specs/a/research/2026-10-01-wave-0.md", "big\n");
    repo.write("docs/specs/a/reviews/2026-10-01-panel.md", "long review\n");
    repo.write("landing/docs/specs/b/CLAUDE.md", "# b\n");
    repo.write("landing/docs/specs/b/phases/phase-2-two/plan.md", "# plan\n");
    repo.write("src/app.ts", "code\n");
    repo.commitAll("specs");
    sha = repo.git("rev-parse", "HEAD");
    commonDir = repo.git("rev-parse", "--path-format=absolute", "--git-common-dir");
  });

  afterAll(() => repo.cleanup());

  test("local replacement commits cannot hide published docs or review markers", async () => {
    const path = "docs/specs/a/CLAUDE.md";
    const replacement = repo.git("rev-parse", "HEAD^");
    repo.git("replace", sha, replacement);
    const root = mkdtempSync(join(repo.root, "fresh-"));
    try {
      const result = await baseCache(gitAt(repo.dir, isolatedRunner), sha, root);
      if (!result.ok) throw Error(result.reason);
      expect(existsSync(join(result.value, "docs/specs/a/reviews"))).toBeTrue();
      expect(await Bun.file(join(result.value, path)).text()).toContain("“quoted” →");
    } finally {
      repo.git("replace", "-d", sha);
    }
  });

  test("the cache ignores replacement blobs, even when the read set is unchanged", async () => {
    const path = "docs/specs/a/CLAUDE.md";
    const blob = repo.git("rev-parse", sha + ":" + path);
    repo.git("replace", blob, sha + ":src/app.ts");
    const root = mkdtempSync(join(repo.root, "blob-"));
    try {
      const result = await baseCache(gitAt(repo.dir, isolatedRunner), sha, root);
      if (!result.ok) throw Error(result.reason);
      expect(await Bun.file(join(result.value, path)).text()).toContain("“quoted” →");
    } finally {
      repo.git("replace", "-d", blob);
    }
  });

  test("published notes survive local and committed export attributes when read from a subproject", async () => {
    const fixture = repo.addWorktree("attributes", "export-attributes");
    const attributes = join(commonDir, "info/attributes");
    try {
      const note = "landing/docs/specs/a/in-flight/phase-1.md";
      const progress = "docs/specs/b/progress.md";
      const plan = "docs/specs/b/phases/phase-1.md";
      const literal = "  $Format:%H$ — work remaining\n\n";
      fixture.write(note, literal);
      fixture.write(progress, "- [ ] Published\n");
      fixture.write(plan, "Phase one\n");
      fixture.write(".gitattributes", plan + " export-ignore\n");
      fixture.commitAll("published notes");
      const tip = fixture.git("rev-parse", "HEAD");
      mkdirSync(join(commonDir, "info"), { recursive: true });
      writeFileSync(attributes, note + " export-subst\n" + progress + " export-ignore\n");
      fixture.write(note, "unpublished edit\n");

      const git = gitAt(join(fixture.dir, "landing"), isolatedRunner);
      const result = await baseCache(git, tip, mkdtempSync(join(repo.root, "attributes-")));
      if (!result.ok) throw Error(result.reason);
      expect(await Bun.file(join(result.value, note)).text()).toBe(literal);
      expect(await Bun.file(join(result.value, progress)).text()).toBe("- [ ] Published\n");
      expect(await Bun.file(join(result.value, plan)).text()).toBe("Phase one\n");
    } finally {
      rmSync(attributes, { force: true });
    }
  });

  test("rejects links and lossy blob reads without leaving a partial cache", async () => {
    const fixture = repo.addWorktree("invalid", "invalid-files");
    const root = mkdtempSync(join(repo.root, "invalid-"));
    const path = join(fixture.dir, "docs/specs/a/linked.md");
    const git = gitAt(fixture.dir, isolatedRunner);
    symlinkSync("CLAUDE.md", path);
    fixture.commitAll("linked note");
    expect((await baseCache(git, fixture.git("rev-parse", "HEAD"), root)).ok).toBeFalse();
    rmSync(path);
    writeFileSync(path, Buffer.from([0xff, 0xfe]));
    fixture.commitAll("invalid UTF-8");
    expect((await baseCache(git, fixture.git("rev-parse", "HEAD"), root)).ok).toBeFalse();
    expect(readdirSync(join(root, "spec-board/base"))).toEqual([]);
  });

  test.each([3, 4])("layout %i caches affected by replacements or export attributes are never reused", async (layout) => {
    const root = mkdtempSync(join(repo.root, "polluted-"));
    const old = join(root, "spec-board/base", sha + "." + layout, "docs/specs/a");
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, "CLAUDE.md"), "local only\n");
    const result = await baseCache(gitAt(repo.dir, isolatedRunner), sha, root);
    if (!result.ok) throw Error(result.reason);
    expect(await Bun.file(join(result.value, "docs/specs/a/CLAUDE.md")).text()).toContain("“quoted” →");
  });

  test("extracts the read set of both spec roots into <common-dir>/spec-board/base/<sha>.<layout>", async () => {
    const result = await baseCache(gitAt(repo.dir, isolatedRunner), sha, commonDir);
    if (!result.ok) throw new Error(result.reason);
    const dir = result.value;

    expect(dir).toBe(join(commonDir, "spec-board", "base", `${sha}.${BASE_LAYOUT}`));
    expect(await Bun.file(join(dir, "docs/specs/a/CLAUDE.md")).text()).toContain("“quoted” →");
    for (const path of ["docs/specs/a/pr-opening.md", "docs/specs/a/phases/phase-1-one.md", "landing/docs/specs/b/phases/phase-2-two/plan.md"]) {
      expect(existsSync(join(dir, path))).toBe(true);
    }
    expect(existsSync(join(dir, "docs/specs/a/research"))).toBe(false);
    expect(existsSync(join(dir, "docs/specs/a/reviews"))).toBe(true);
    expect(readdirSync(join(dir, "docs/specs/a/reviews"))).toEqual([]);
    expect(existsSync(join(dir, "landing/docs/specs/b/reviews"))).toBe(false);
    expect(existsSync(join(dir, "src"))).toBe(false);
  });

  test("a cached sha is reused without running git", async () => {
    const first = await baseCache(gitAt(repo.dir, isolatedRunner), sha, commonDir);
    const noGit = gitAt(repo.dir, { run: () => ({ code: 1, stdout: "", stderr: "git must not run" }) });
    expect(await baseCache(noGit, sha, commonDir)).toEqual(first);
  });

  test("an empty cached folder is a miss, so a half-made cache never hides every spec", async () => {
    const empty = repoWithOrigin("spec-base-empty-");
    empty.write("docs/specs/d/CLAUDE.md", "# d\n");
    empty.commitAll("one spec");
    const emptySha = empty.git("rev-parse", "HEAD");
    const emptyCommon = empty.git("rev-parse", "--path-format=absolute", "--git-common-dir");
    mkdirSync(join(emptyCommon, "spec-board", "base", `${emptySha}.${BASE_LAYOUT}`), { recursive: true });

    const result = await baseCache(gitAt(empty.dir, isolatedRunner), emptySha, emptyCommon);

    expect(result.ok && existsSync(join(result.value, "docs/specs/d/CLAUDE.md"))).toBe(true);
    empty.cleanup();
  });

  test("a repo with one spec root still loads", async () => {
    const single = repoWithOrigin("spec-base-single-");
    single.write("docs/specs/c/CLAUDE.md", "# c\n");
    single.commitAll("one root");
    const singleCommon = single.git("rev-parse", "--path-format=absolute", "--git-common-dir");

    const result = await baseCache(gitAt(single.dir, isolatedRunner), single.git("rev-parse", "HEAD"), singleCommon);

    expect(result.ok && existsSync(join(result.value, "docs/specs/c/CLAUDE.md"))).toBe(true);
    single.cleanup();
  });
});
