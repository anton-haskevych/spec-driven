import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt, gitCommonDir, type Git } from "../core/git";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { RECORD_COPY_SUFFIX, readRecordCopy, recordCopyRoot, refreshRecordCopy } from "../record/mirror";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

const LIST = "specs/alpha/list.json";

describe("the record's local copy (real git)", () => {
  let repo: TestRepo;
  let git: Git;
  let port: RecordPort;
  let commonDir: string;

  beforeEach(() => {
    repo = repoWithOrigin("spec-record-mirror-");
    git = gitAt(repo.dir, isolatedRunner);
    const made = gitRecordPort(git);
    const common = gitCommonDir(git);
    if (!made || !common.ok) throw new Error("setup");
    port = made;
    commonDir = common.value;
  });
  afterEach(() => repo.cleanup());

  const write = async (value: string): Promise<string> => {
    const written = await writeRecord(port, () => ({ ops: [{ op: "replace", path: LIST, doc: { value } }] }), { validate: () => [] });
    if (written.kind !== "landed") throw new Error(written.kind);
    return written.tip;
  };

  for (const suffix of [`.${RECORD_LAYOUT}`, `.${RECORD_LAYOUT}.raw-v1`]) {
    test(`a copy from the old ${suffix} cache is neither read nor reused for the same tip`, async () => {
      const tip = await write("published");
      const old = join(recordCopyRoot(commonDir), tip + suffix);
      mkdirSync(join(old, "specs/alpha"), { recursive: true });
      writeFileSync(join(old, LIST), '{"value":"filtered"}');
      expect(readRecordCopy(commonDir, new Date())).toBeUndefined();
      const refreshed = await refreshRecordCopy(git, commonDir, tip);
      if (!refreshed.ok) throw Error(refreshed.reason);
      expect(readFileSync(join(refreshed.value, LIST), "utf8")).toBe(serializeDoc({ value: "published" }));
      expect(readRecordCopy(commonDir, new Date())?.tip).toBe(tip);
    });
  }

  for (const object of ["commit", "blob"]) {
    test(`the mirror stores the published snapshot during a local ${object} replacement`, async () => {
      const tip = await write("published");
      const other = port.commit({ kind: "at", sha: tip }, [{ path: LIST, text: '{"value":"local"}' }], "local");
      if (!other.ok) throw Error(other.reason);
      const id = (sha: string) => object === "commit" ? sha : repo.git("rev-parse", `${sha}:${LIST}`);
      const original = id(tip);
      repo.git("replace", original, id(other.value));
      const refreshed = await refreshRecordCopy(git, commonDir, tip);
      repo.git("replace", "-d", original);
      if (!refreshed.ok) throw Error(refreshed.reason);
      expect(readFileSync(join(refreshed.value, LIST), "utf8")).toBe(serializeDoc({ value: "published" }));
      expect(readRecordCopy(commonDir, new Date())?.tip).toBe(tip);
    });
  }

  for (const attr of ["export-ignore", "export-subst"]) {
    test(`local ${attr} cannot change the board's published document`, async () => {
      const value = "Original ✓ $Format:%H$";
      const tip = await write(value);
      repo.write(".git/info/attributes", `${LIST} ${attr}\n`);
      expect(repo.git("check-attr", attr, "--", LIST)).toBe(`${LIST}: ${attr}: set`);
      const refreshed = await refreshRecordCopy(git, commonDir, tip);
      if (!refreshed.ok) throw Error(refreshed.reason);
      expect(readFileSync(join(refreshed.value, LIST), "utf8")).toBe(serializeDoc({ value }));
    });
  }

  test("a nested project mirrors all record paths despite committed export attributes", async () => {
    const shared = '  {"future":"✓"}\r\n';
    const docs = [
      { path: ".gitattributes", text: "extensions export-ignore\n" },
      { path: LIST, text: shared },
      { path: "extensions/a b.json", text: shared },
      { path: "empty", text: "" },
    ];
    const tip = port.commit({ kind: "absent" }, docs, "other board files");
    if (!tip.ok) throw Error(tip.reason);
    const nested = join(repo.dir, "apps/landing");
    mkdirSync(nested, { recursive: true });
    const refreshed = await refreshRecordCopy(gitAt(nested, isolatedRunner), commonDir, tip.value);
    if (!refreshed.ok) throw Error(refreshed.reason);
    for (const { path, text } of docs) expect(readFileSync(join(refreshed.value, path), "utf8")).toBe(text);
  });

  test("an unsupported linked document cannot replace the last complete mirror", async () => {
    const previous = await write("complete");
    expect((await refreshRecordCopy(git, commonDir, previous)).ok).toBeTrue();
    repo.write("other.json", "{}");
    symlinkSync("other.json", join(repo.dir, "linked.json"));
    repo.commitAll("tree containing symlink");
    const result = await refreshRecordCopy(git, commonDir, repo.git("rev-parse", "HEAD"));
    expect(result.ok).toBeFalse();
    expect(readRecordCopy(commonDir, new Date())?.tip).toBe(previous);
    expect(readdirSync(recordCopyRoot(commonDir))).toEqual([previous + RECORD_COPY_SUFFIX]);
  });

  test("one versioned folder per tip holding the record's original files", async () => {
    const tip = await write("one");
    const refreshed = await refreshRecordCopy(git, commonDir, tip);
    expect(refreshed).toEqual({ ok: true, value: join(recordCopyRoot(commonDir), tip + RECORD_COPY_SUFFIX) });
    expect(JSON.parse(readFileSync(join(refreshed.ok ? refreshed.value : "", LIST), "utf8"))).toEqual({ value: "one" });
    expect(readRecordCopy(commonDir, new Date())).toMatchObject({ tip, dir: refreshed.ok ? refreshed.value : "" });
  });

  test("two copies are kept; the newest is the one read", async () => {
    const tips = [await write("one"), await write("two"), await write("three")];
    for (const tip of tips) await refreshRecordCopy(git, commonDir, tip);
    expect(readdirSync(recordCopyRoot(commonDir)).toSorted()).toEqual(tips.slice(1).map((tip) => tip + RECORD_COPY_SUFFIX).toSorted());
    expect(readRecordCopy(commonDir, new Date())?.tip).toBe(tips[2]);
  });

  test("a reader during a refresh sees the last whole copy, never the half-extracted one", async () => {
    const tip = await write("one");
    await refreshRecordCopy(git, commonDir, tip);
    mkdirSync(join(recordCopyRoot(commonDir), ".tmp-refreshing"));
    expect(readRecordCopy(commonDir, new Date())?.tip).toBe(tip);
  });

  test("its age is the time since a fetch last confirmed it; a refresh of the same tip renews it", async () => {
    const tip = await write("one");
    const refreshed = await refreshRecordCopy(git, commonDir, tip);
    if (!refreshed.ok) throw new Error(refreshed.reason);
    const longAgo = new Date(Date.now() - 14 * 60_000);
    utimesSync(refreshed.value, longAgo, longAgo);
    expect(readRecordCopy(commonDir, new Date())?.ageMs).toBeGreaterThanOrEqual(14 * 60_000);
    await refreshRecordCopy(git, commonDir, tip);
    expect(readRecordCopy(commonDir, new Date())?.ageMs).toBeLessThan(60_000);
  });

  test("no copy yet reads as none", () => {
    expect(readRecordCopy(commonDir, new Date())).toBeUndefined();
  });
});
