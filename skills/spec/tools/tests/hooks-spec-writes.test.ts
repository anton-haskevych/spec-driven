import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionStateFile } from "../core/session-state";
import { readSpecWrites, recordSpecWrite, specWriteOf } from "../hooks/spec-writes";

const HOOK = join(import.meta.dir, "..", "hooks", "spec-writes.ts");
const REPO = "/work/app";
const inRepo = (path: string) => path === join(REPO, ".git");

const edit = (filePath: string, extra: object = {}) => ({ session_id: "s1", tool_name: "Edit", tool_input: { file_path: filePath }, cwd: REPO, ...extra });

describe("specWriteOf", () => {
  test("a write under a spec root is recorded against git's root, with its root-relative path", () => {
    expect(specWriteOf(edit(`${REPO}/docs/specs/x/design.md`), inRepo)).toEqual({ session: "s1", write: { root: REPO, path: "docs/specs/x/design.md" } });
    expect(specWriteOf(edit(`${REPO}/api/docs/specs/_ledger/gotcha-x.md`), inRepo)?.write.path).toBe("api/docs/specs/_ledger/gotcha-x.md");
  });

  test("every writing tool counts, NotebookEdit by its notebook_path", () => {
    for (const tool of ["Write", "Edit", "MultiEdit"]) expect(specWriteOf(edit(`${REPO}/docs/specs/x/a.md`, { tool_name: tool }), inRepo)).toBeDefined();
    const notebook = { session_id: "s1", tool_name: "NotebookEdit", tool_input: { notebook_path: `${REPO}/docs/specs/x/n.ipynb` } };
    expect(specWriteOf(notebook, inRepo)?.write.path).toBe("docs/specs/x/n.ipynb");
  });

  test("a relative path resolves against the session's folder, and a subagent's write is the session's", () => {
    expect(specWriteOf(edit("docs/specs/x/a.md", { agent_id: "sub-1" }), inRepo)?.write).toEqual({ root: REPO, path: "docs/specs/x/a.md" });
  });

  test("code, docs too deep to be a spec root, other tools and files outside a repo are not recorded", () => {
    expect(specWriteOf(edit(`${REPO}/src/docs/specs.ts`), inRepo)).toBeUndefined();
    expect(specWriteOf(edit(`${REPO}/a/b/docs/specs/x/design.md`), inRepo)).toBeUndefined();
    expect(specWriteOf(edit(`${REPO}/docs/specs/x/a.md`, { tool_name: "Read" }), inRepo)).toBeUndefined();
    expect(specWriteOf(edit("/elsewhere/docs/specs/x/a.md"), inRepo)).toBeUndefined();
    expect(specWriteOf({ tool_name: "Edit", tool_input: { file_path: `${REPO}/docs/specs/x/a.md` } }, inRepo)).toBeUndefined();
    expect(specWriteOf("nope", inRepo)).toBeUndefined();
  });
});

describe("the record file", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "spec-writes-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("reads back each write once, per session; none recorded reads empty", () => {
    expect(readSpecWrites("s1", dir)).toEqual([]);
    recordSpecWrite(edit(`${REPO}/docs/specs/x/design.md`), dir, inRepo);
    recordSpecWrite(edit(`${REPO}/docs/specs/x/design.md`), dir, inRepo);
    recordSpecWrite(edit(`${REPO}/src/app.ts`), dir, inRepo);
    expect(readSpecWrites("s1", dir)).toEqual([{ root: REPO, path: "docs/specs/x/design.md" }]);
    expect(readSpecWrites("s2", dir)).toEqual([]);
  });

  test("a damaged line is skipped, the rest still read", () => {
    writeFileSync(sessionStateFile("spec-writes", "s1", { dir, ext: "jsonl" }), `{broken\n${JSON.stringify({ root: REPO, path: "docs/specs/x/a.md" })}\n{"root":1}\n`);
    expect(readSpecWrites("s1", dir)).toEqual([{ root: REPO, path: "docs/specs/x/a.md" }]);
  });

  test("the script records from stdin and prints nothing", () => {
    const repo = mkdtempSync(join(tmpdir(), "spec-writes-repo-"));
    try {
      writeFileSync(join(repo, ".git"), "gitdir: /elsewhere\n");
      const run = Bun.spawnSync(["bun", HOOK], { stdin: Buffer.from(JSON.stringify(edit(`${repo}/docs/specs/x/a.md`))), env: { ...process.env, TMPDIR: dir } });
      expect({ code: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() }).toEqual({ code: 0, stdout: "", stderr: "" });
      expect(readSpecWrites("s1", dir)).toEqual([{ root: repo, path: "docs/specs/x/a.md" }]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
