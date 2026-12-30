import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { revisionFixture } from "./revision-fixture";
import { createTree, type Tree } from "./tree";
import { docOf, seedRecord } from "./fake-record";
import { specDoc } from "./record-factories";
import { RECORD_LAYOUT } from "../record/layout";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function coupled() {
  const fixture = revisionFixture(tree);
  const { runner, run } = fixture;
  const base = "1".repeat(40), file = "2".repeat(40), later = "3".repeat(40);
  const branch = { tip: base, head: base, pushes: 0, changed: false, reachable: true, message: "", text: "" };
  const path = "docs/specs/alpha/phases/phase-3-check.md";
  const other = runner.run;
  runner.run = (argv, options) => {
    const ok = (stdout = "", code = 0) => ({ code, stdout, stderr: "" });
    if (argv[1] === "rev-parse" && argv[2] === "HEAD") return ok(branch.head);
    if (argv[1] === "ls-remote" && argv.at(-1) === "refs/heads/feat/x") return ok(branch.tip + "\trefs/heads/feat/x");
    if (argv[1] === "hash-object") {
      branch.text = readFileSync(String(options?.stdin).trim(), "utf8");
      return ok("4".repeat(40));
    }
    if (argv[1] === "commit-tree" && argv.includes("-p")) {
      branch.message = argv.at(-1)!;
      return ok(file);
    }
    if (argv[1] === "push" && argv.includes(file + ":refs/heads/feat/x")) {
      if (argv.includes("--no-verify") || !argv.includes("--atomic") || !argv.includes("--force-with-lease=refs/heads/feat/x:" + base)) throw Error("unprotected");
      branch.pushes++;
      // Git LFS asks the remote once for each ref, so a revision of 20 phases spends this long in the hook.
      if ((options?.timeoutMs ?? Infinity) < 12_000) return { code: 124, stderr: "timed out", stdout: "" };
      const result = other(argv, options);
      if (!result.code) branch.tip = file;
      return { code: 1, stderr: "lost reply", stdout: "" };
    }
    if (argv[1] === "merge") return ok("", 1);
    if (argv[1] === "--no-replace-objects") {
      if (argv[2] === "show") return ok(argv[5] === file ? base + " " + branch.message : file + " later");
      if (argv[2] === "diff-tree") return ok(path + "\0");
      if (argv[2] === "cat-file" && argv[3] === "blob") return ok(argv[4] === file + ":" + path ? branch.text : "later");
      if (argv[2] === "merge-base") return ok("", branch.reachable ? 0 : 1);
      if (argv[2] === "diff") return ok("", branch.changed ? 1 : 0);
    }
    if (["read-tree", "update-index", "write-tree", "-c", "--literal-pathspecs", "fetch"].includes(argv[1]!)) return ok();
    return other(argv, options);
  };
  const preview = () => run("revise", "alpha", "--file", tree.write("draft.json", JSON.stringify({ planVersion: 1, changes: [
    { addPhase: { title: "Check", tasks: ["Confirm"], edges: { work: "setup" } } },
  ] })));
  const apply = (review: string) => run("revise", "alpha", "--file", tree.write("review.json", review), "--apply");
  return { ...fixture, branch, file, later, preview, apply };
}

test("a lost coupled reply is proved at the paired commits after both tips advance", async () => {
  const { branch, record, preview, apply, file, later, run } = coupled();
  const original = await preview();
  expect(await apply(original)).toContain("checkout pending");
  const second = await run("revise", "alpha", "--file", tree.write("draft.json", JSON.stringify({ planVersion: 2,
    changes: [{ changeTask: { phase: "2", action: "add", texts: ["Another"] } }] })));
  expect(await apply(second)).toMatch(/^plan: revision confirmed/);
  const saved = record.tip;
  branch.head = branch.tip = later;
  expect(await apply(original)).toBe("plan: revision confirmed at " + file);
  branch.changed = true;
  expect(await apply(original)).toContain("subsequently changed");
  branch.reachable = false;
  expect(await apply(original)).toContain("unconfirmed");
  expect(record.tip).toBe(saved);
  expect(branch.pushes).toBe(1);
});

test("a hook that rejects the documents and the board explains the denial without retrying", async () => {
  const { runner, record, preview, apply } = coupled();
  const original = await preview(), before = record.tip, git = runner.run;
  let pushes = 0;
  runner.run = (argv, options) => {
    if (argv[1] !== "push") return git(argv, options);
    pushes++;
    const rows = argv.slice(argv.indexOf("origin") + 1).map(pair => "!\t" + pair + "\t[remote rejected] (pre-receive hook declined)");
    return { code: 1, stdout: ["To origin", ...rows, "Done"].join("\n"), stderr: "remote: protected board" };
  };
  expect(await apply(original)).toContain("protected board");
  expect([pushes, record.tip]).toEqual([1, before]);
});

test("a changed origin cannot receive a reviewed revision", async () => {
  const { origin, branch, record, preview, apply } = coupled();
  const original = await preview(), before = record.tip;
  origin.url = "https://example.test/other/repo.git";
  expect(await apply(original)).toContain("changed");
  expect(record.tip).toBe(before);
  expect(branch.pushes).toBe(0);
});

test("old ordered receipts still confirm and a missing original history cannot cause another write", async () => {
  const { record, run } = revisionFixture(tree);
  const older = { spec: "alpha", draft: { planVersion: 1, changes: [] }, sources: [{ name: "alpha", source: "board" }], summary: ["legacy"] };
  const lastRevision = createHash("sha256").update(JSON.stringify(older)).digest("hex");
  const path = "specs/alpha/spec.json";
  const tip = seedRecord(record, { [path]: specDoc({ name: "alpha", phases: ["1","2"], layout: RECORD_LAYOUT, lastRevision }) });
  const apply = (preview: object) => run("revise", "alpha", "--file", tree.write("receipt.json", JSON.stringify(preview)), "--apply");
  expect(await apply(older)).toBe("plan: revision confirmed at " + tip);
  const current = JSON.parse(await run("revise", "alpha", "--file", tree.write("change.json", JSON.stringify({ planVersion: 1,
    changes: [{ changeTask: { phase: "2", action: "add", texts: ["One"] } }] }))));
  record.tip = record.commits.get(tip)?.parent;
  const replaced = record.tip;
  expect(await apply(current)).toContain("history unconfirmed");
  expect(record.tip).toBe(replaced);
  expect(docOf(record, path)).toMatchObject({ planVersion: 1 });
});
