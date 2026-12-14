import { expect, test } from "bun:test";
import { mkdirSync, unlinkSync, readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { blobVersion, serializeDoc } from "../record/document";
import { outboxDir } from "../record/outbox";
import { pageSummary } from "../runtime/codex/page-summary";
import { runPageRequest } from "../runtime/codex/page-request";
import { inspectLocalRecord } from "../runtime/codex/record-status";
import { gitStub } from "./stub-runner";
import { createTree, JOINED_STUB, withSettings } from "./tree";
import { prDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT, RECORD_TRACKING_REF } from "../record/layout";
import { localPageEvidence } from "../page/managed";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc } from "./record-factories";

const spec = "checkout";
const tip = { kind: "at", sha: "a".repeat(40) } as const;
const files = { progress: "## Phases\n", phases: [] };
const pr = prDoc({ state: "open", number: 875, headRefOid: "b".repeat(40) });
const docs = {
  [META_PATH]: { layout: RECORD_LAYOUT },
  ...joinedDocs(spec, [phaseDoc({ pr: "A" })], { layout: RECORD_LAYOUT }),
  [prDocPath(spec, "A")]: { ...pr, extra: "private" },
};

test("local export shows changed and missing paths alongside the recorded PR without applying edits", () => {
  const view = viewOf(docs, tip);
  const before = structuredClone(files);
  const detail = localPageEvidence(view, { spec, files });
  expect(detail).toEqual({
    spec, recordedPrs: [pr], export: { changed: ["progress.md"], missing: ["phases/phase-1.md"] },
  });
  expect(files).toEqual(before);
  expect(view.doc(prDocPath(spec, "A"))).toEqual({ ...pr, extra: "private" });
});

const now = new Date("2026-12-12T10:00:00Z");
const actor = { ref: { source: LOCAL_CODEX, id: "editor" }, host: hostname() };

function checkout() {
  const tree = createTree();
  withSettings(tree);
  const cwd = realpathSync(tree.root);
  const commonDir = join(cwd, ".git");
  mkdirSync(commonDir);
  const entries = Object.entries(docs).map(([path, doc]) => {
    const text = serializeDoc(doc);
    const id = blobVersion(text);
    return { row: "100644 blob " + id + "\t" + path + "\0", body: id + " blob " + Buffer.byteLength(text) + "\n" + text + "\n" };
  });
  const origin = { stdout: "https://fixture.invalid/project\n" };
  const runner = gitStub({ commonDir, answers: [
    [["git", "remote", "get-url", "--all", "origin"], origin],
    [["git", "remote", "get-url", "--push", "--all", "origin"], origin],
    [["git", "remote", "get-url", "origin"], origin],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF], { code: 1 }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF],
      { stdout: RECORD_TRACKING_REF + "\t" + tip.sha + "\t\n" }],
    [["git", "cat-file", "-t", tip.sha], { stdout: "commit" }],
    [["git", "ls-tree", "-r", "-z", tip.sha], { stdout: entries.map(e => e.row).join("") }],
    [["git", "cat-file", "--batch"], { stdout: entries.map(e => e.body).join("") }],
  ] });
  const queue = relative(cwd, outboxDir(commonDir));
  const folder = tree.spec(spec, { "progress.md": files.progress });
  async function page(args = ["--local", "--json"], refresh = async () => true) {
    const reader = inspectLocalRecord(cwd, { actor, now, refresh }, runner);
    if (!reader?.current) throw Error("no local reader");
    const result = await runPageRequest(["page", ...args], undefined, async () => reader);
    if (!result.ok) throw Error(result.reason);
    return result.value;
  }
  return { tree, folder, queue, page, runner };
}

test("private page shows recorded PRs and export paths without applying or disclosing queued work", async () => {
  const { tree, folder, queue, page, runner } = checkout();
  try {
    const text = JSON.stringify({ n: 1, queuedAt: now.toISOString(), session: "another", command: "field",
      args: { spec, value: "secret" }, refused: "private" });
    const file = tree.write(join(queue, "1.json"), text);
    const result = await page();
    expect(JSON.parse(result)).toMatchObject({
      snapshot: { readOnly: true, record: "cached", tip: tip.sha, pending: 1, queue: [{ n: 1, status: "other" }] },
      page: { specs: [{ spec, recordedPrs: [pr], export: { changed: ["progress.md"], missing: ["phases/phase-1.md"] } }] },
    });
    const html = await page(["--local"]);
    expect(html).toContain("Recorded PR #875");
    expect(html).toContain("phases/phase-1.md");
    expect(html).toContain("1 local pending entry");
    expect(result + html).not.toMatch(/secret|private|refused/);
    expect(JSON.parse(await page(["summary"]))).toEqual(pageSummary(viewOf(docs, tip), 1));
    expect(readFileSync(file, "utf8")).toBe(text);
    expect(readFileSync(join(folder.dir, "progress.md"), "utf8")).toBe(files.progress);
    expect(runner.calls.some(([, name]) => name && ["push", "fetch", "ls-remote", "update-ref", "commit-tree"].includes(name))).toBeFalse();
  } finally { tree.cleanup(); }
});

test("unstable or missing files leave recorded PRs and unknown pending work visible", async () => {
  const { tree, queue, page } = checkout();
  try {
    expect(JSON.parse(await page()).snapshot.pending).toBe(0);
    const file = tree.write(join(queue, "unexpected"), "preserve");
    const result = await page(undefined, async () => {
      tree.write("docs/specs/checkout/progress.md", "changed");
      return true;
    });
    expect(JSON.parse(result)).toMatchObject({ snapshot: { pending: null, queue: null },
      page: { specs: [{ recordedPrs: [pr], export: null }] } });
    unlinkSync(join(tree.root, "docs/specs/checkout/progress.md"));
    expect(await page(["--local"])).toContain("Export preview unavailable");
    expect(readFileSync(file, "utf8")).toBe("preserve");
  } finally { tree.cleanup(); }
});

test("a queue change during projection invalidates the snapshot", async () => {
  const { tree, queue, page, runner } = checkout();
  try {
    const run = runner.run;
    runner.run = (argv, options) => {
      if (argv[1] === "ls-tree") tree.write(join(queue, "1.json"), "new work");
      return run(argv, options);
    };
    await expect(page()).rejects.toThrow("No verified board");
    expect(runner.calls.some(([, name]) => name === "ls-tree")).toBeTrue();
  } finally { tree.cleanup(); }
});

test("a missing board banner still changes otherwise current progress", () => {
  const view = viewOf(docs, tip);
  const progress = "## Phases\n\n- [ ] Phase 1 — Phase 1 → `phases/phase-1.md`\n";
  const preview = (text: string) => localPageEvidence(view, { spec, files: { progress: text, phases: [] } });
  expect(preview(progress)?.export?.changed).toEqual(["progress.md"]);
  expect(preview(JOINED_STUB + progress)?.export?.changed).toEqual([]);
});
