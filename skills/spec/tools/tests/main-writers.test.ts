import { expect, spyOn, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { landOnMain } from "../core/land-on-main";
import { systemAsyncRunner } from "../core/run";
import { change } from "../hub/change";
import { inHub } from "../hub/open";
import { receipts } from "../publish/doc-receipts";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { isUnfinished } from "../publish/publications";
import { publishDocs } from "../publish/publish";
import { base, writer } from "./main-writer";
import { createTree } from "./tree";

test("a sender replaced during a hook cannot credit the push or discard its evidence", () => {
  const tree = createTree();
  try {
    tree.write("tip", base);
    const { git, publish } = writer(tree.root, "second", "https://example.test/o/replaced.git");
    const replaced: Git = { ...git, run(args: readonly string[], options = {}) {
      const result = networkGit(git).run(args, options);
      if (args[0] === "push") {
        const taken = inHub(hub => change(hub, db => ({
          ok: true, events: "bookkeeping",
          value: db.run("UPDATE leases SET epoch = epoch + 1, until = 0 WHERE name LIKE '%example.test/o/replaced%'").changes,
        })));
        expect(taken).toMatchObject({ ok: true, value: 1 });
      }
      return result;
    } };
    expect(publish(replaced)).toContain("ownership changed");
    expect(receipts(git, "main", () => true)).toEqual([]);
    expect(isUnfinished({ commonDir: tree.root + "/work/.git", branch: "main" })).toBeTrue();
    expect(publish()).toContain("without resending");
    expect(readFileSync(tree.root + "/sends", "utf8")).toBe("second a hook\n");
  } finally { tree.cleanup(); }
});

test("a second missing reply cannot credit a different plan with the first delivery", () => {
  const tree = createTree();
  try {
    tree.write("tip", base);
    tree.write("resume", "");
    const a = writer(tree.root, "first"), b = writer(tree.root, "second");
    const timeout = { code: 124, stdout: "", stderr: "timed out" };
    let offline = false;
    const disconnected = (git: Git): Git => ({
      out: (args: readonly string[], options = {}) => offline && args[0] === "ls-remote" ? { ok: false, reason: "offline" } : networkGit(git).out(args, options),
      run(args: readonly string[], options = {}) {
        const result = networkGit(git).run(args, options);
        if (args[0] === "push") { offline = true; return timeout; }
        return result;
      },
    });
    expect(a.publish(disconnected(a.git))).toContain("unconfirmed");
    expect(b.publish(disconnected(b.git))).toContain("unconfirmed");
    expect(b.publish()).toContain("published second");
    expect(readFileSync(tree.root + "/sends", "utf8")).toBe("first a hook\nsecond b hook\n");
  } finally { tree.cleanup(); }
});

test.each(["field", "lane"])("a lost reply on a %s write is checked against the attempted commit", async name => {
  const tree = createTree();
  try {
    tree.write("tip", base);
    const { git } = writer(tree.root, name);
    const lost: Git = { ...git, run(args: readonly string[], options = {}) {
      const result = networkGit(git).run(args, options);
      return args[0] === "push" ? { code: 124, stdout: "", stderr: "timed out" } : result;
    } };
    if (name === "lane") {
      expect(publishDocs(lost, { defaultBranch: "main", spec: "lane" })).toMatchObject({
        ok: true, value: { kind: "published", sha: "1".repeat(40), snapshotMerged: { ok: true } },
      });
      expect(readFileSync(tree.root + "/sends", "utf8")).toBe("lane a hook\n");
      return;
    }
    const result = await landOnMain(lost, "main", () => ({ kind: "write", file: "docs/specs/z/CLAUDE.md", text: "active", landed: true, message: "status" }));
    expect(result).toMatchObject({ kind: "landed", sha: "d".repeat(40) });
    expect(readFileSync(tree.root + "/sends", "utf8")).toBe("field a skip\n");
  } finally { tree.cleanup(); }
});

test("two named saves and a field edit take turns while a different project can land", async () => {
  const tree = createTree(), { root } = tree;
  tree.write("tip", base);
  tree.write("other", base);
  const first = systemAsyncRunner.run([process.execPath, import.meta.dir + "/main-writer.ts", root], {
    env: { SPEC_HUB: process.env.SPEC_HUB }, timeoutMs: 4000,
  });
  const field = writer(root, "field", "git@example.test:O/R.git");
  const edit = (w: typeof field) => landOnMain(w.git, "main", () => ({
    kind: "write", file: "docs/specs/z/CLAUDE.md", text: "active", landed: true, message: "status",
  }));
  const pending = () => isUnfinished({ commonDir: root + "/work/.git", branch: "main" }, path => path.includes("/first/"));
  let waited = false;
  const sleep = Bun.sleepSync;
  try {
    for (const until = Date.now() + 2500; !existsSync(root + "/paused") && Date.now() < until;) await Bun.sleep(5);
    if (!existsSync(root + "/paused")) throw Error(JSON.stringify(await first));
    const waiting = edit(field);
    const independent = await edit(writer(root, "other", "https://example.test/o/another.git"));
    const earlyReads = [...field.reads];
    const pause = spyOn(Bun, "sleepSync").mockImplementation(ms => {
      if (!waited) {
        waited = pending();
        tree.write("resume", "");
      }
      sleep(ms);
    });
    const second = writer(root, "second");
    let report;
    try { report = second.publish(); }
    finally { pause.mockRestore(); tree.write("resume", ""); }
    const [sent, result] = await Promise.all([first, waiting]);
    expect(sent.stdout).toContain("published first");
    expect(report).toContain("published second");
    expect(waited).toBe(true);
    expect(earlyReads).toEqual([]);
    expect(independent.kind).toBe("landed");
    expect(result.kind).toBe("landed");
    expect(readFileSync(root + "/sends", "utf8").trim().split("\n")).toEqual(["first a hook", "other a skip", "second b hook", "field c skip"]);
    expect(pending()).toBe(false);
  } finally {
    tree.write("resume", "");
    await first;
    tree.cleanup();
  }
});
