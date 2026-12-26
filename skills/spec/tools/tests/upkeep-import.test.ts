import { expect, test } from "bun:test";
import { loadBacklog } from "../backlog/items";
import { buildBoard } from "../board/lanes";
import { renderBoard } from "../board/render";
import { portfolioTable } from "../commands/list";
import { gitAt } from "../core/git";
import { committedDocs } from "../core/spec-docs";
import { validateRecordDoc } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { archiveFiles } from "../plan/upkeep-archives";
import { upkeepBatch } from "../plan/upkeep-batch";
import { upkeepChoices } from "../plan/upkeep-choices";
import { fileEvidence } from "../portfolio/cards";
import { writeRecord } from "../record/write";
import { boardInputs } from "./board-factories";
import { docOf, fakeRecord, seedRecord, viewOf, viewOfTexts } from "./fake-record";
import { cardDoc, sourceDoc } from "./record-factories";
import { specFiles } from "./join-fixtures";
import { stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const dir = "docs/specs/_backlog/";
const text = "---\ntitle: Run: report\ntags: ['Work: setup']\npriority: p2\n---\n  Build 12345678901\n";
const now = new Date("2026-12-26T12:00:00Z");

test("a retry allocates whole imports after joins and repairs at the winning tip", async () => {
  const files = new Map([[dir + "a.md", text], [dir + "b.md", text], ["docs/specs/prep/CLAUDE.md", "# Prep"],
    ["docs/specs/join/CLAUDE.md", "# Join"]]);
  for (const [path, body] of specFiles([{ id: "1", tasks: ["Ship"], edges: "pr: A" }])) files.set("docs/specs/join/" + path, body);
  const docs = committedDocs("a".repeat(40), files);
  const port = fakeRecord();
  const winner = cardDoc({ id: "c1", title: "Competitor" });
  port.racerBeforeNextPush = () => {
    seedRecord(port, { "cards/0/c1.json": winner, "sources/c1/a.json": sourceDoc({ card: "c1", role: "mention", app: "backlog", ref: dir + "a.md" }) });
  };
  const run = () => writeRecord(port, view => {
    const batch = upkeepBatch(view, upkeepChoices(docs, view, new Map(), now), 10);
    return batch.ops.length ? batch : { unchanged: true };
  }, { validate: validateRecordDoc });
  expect((await run()).kind).toBe("landed");
  expect(docOf(port, "cards/0/c1.json")).toEqual(winner);
  expect(docOf(port, "cards/0/c2.json")).toMatchObject({ coveredBy: ["join"] });
  expect(docOf(port, "cards/0/c3.json")).toMatchObject({ coveredBy: ["prep"] });
  expect(docOf(port, "cards/0/c4.json")).toMatchObject({ priority: "p2", tags: ["Work: setup"], title: "Run: report" });
  expect(docOf(port, "sources/c4/a.json")).toMatchObject({ role: "origin", app: "backlog", ref: dir + "a.md", quote: "  Build [number]" });
  expect(docOf(port, "cards/0/c5.json")).toBeUndefined();
  expect(port.commits.get(port.tip!)!.message).toMatch(/\nBacklog-Blob: c4 [a-f0-9]{40}$/);
  expect((await run()).kind).toBe("landed");
  expect(docOf(port, "sources/c5/a.json")).toMatchObject({ ref: dir + "b.md" });
  const tip = port.tip;
  await run();
  expect(port.tip).toBe(tip);
});

test("invalid, resolved and nested files stay intact without leaking content or blocking peers", () => {
  const files = new Map([[dir + "missing.md", "no title"], [dir + "contact.md", text + "private@example.org"],
    [dir + "invalid.md", text.replace("p2", "urgent")], [dir + "old.md", text.replace("priority: p2", "resolution: dropped")],
    [dir + "tags.md", text.replace("setup", "private")], [dir + "_closed/closed.md", text], [dir + "ok.md", text]]);
  const docs = committedDocs("a".repeat(40), files);
  const view = viewOf({});
  const batch = upkeepBatch(view, upkeepChoices(docs, view, new Map(), now));
  expect(batch.ops).toMatchObject([{ path: "cards/0/c1.json" }, { doc: { ref: dir + "ok.md" } }]);
  expect(batch.stayed.map(item => item.spec).sort()).toEqual(["contact.md", "invalid.md", "missing.md", "old.md", "tags.md"]);
  expect(JSON.stringify(batch.stayed)).not.toContain("private");
});

test("after a lost reply the board and table hide only the original source eligible for archive", async () => {
  const file = dir + "report.md";
  const docsOf = (body: string) => committedDocs("a".repeat(40), new Map([[file, body]]));
  const port = fakeRecord();
  const docs = docsOf(text);
  const run = () => writeRecord(port, view => upkeepBatch(view, upkeepChoices(docs, view, new Map(), now)), { validate: validateRecordDoc });
  port.nextPush = "lost";
  expect((await run()).kind).toBe("offline");
  const tip = port.tip!;
  expect(tip).toBeDefined();
  expect((await run()).kind).toBe("unchanged");
  expect(port.tip).toBe(tip);
  const view = viewOfTexts(port.filesAt(tip), { kind: "at", sha: tip });
  const message = port.commits.get(tip)!.message;
  const trailer = message.split("Backlog-Blob: ")[1];
  const added = (path: string) => `:000000 100644 ${"0".repeat(40)} ${view.version(path)} A\0${path}\0`;
  const history = "\x1e" + message.split("\n")[0] + "\x1f" + trailer + "\0" + added("cards/0/c1.json") + added("sources/c1/a.json");
  const retry = (body: string, log: string, warning?: string) => {
    const runner = stubRunner([
      [["git", "log"], { stdout: log }],
      [["git", "--literal-pathspecs", "ls-tree"], { stdout: "100644 blob abc\t" + dir + "_closed/report.md\0" }],
    ]);
    const tree = createTree();
    try {
      tree.write(file, body);
      const git = gitAt(tree.root, runner);
      const plans = planSourceOf({ kind: "read", view, live: true });
      const files = loadBacklog(tree.root);
      const cardFiles = { files, projectDir: tree.root, boardOn: true, evidence: fileEvidence(git, view, files, tree.root) };
      const board = buildBoard(boardInputs([], { plans, cardFiles }), now);
      const table = (...args: string[]) => portfolioTable(tree.root, args, "2026-12-26", plans, view, [], runner);
      const json = JSON.parse(table("--json"));
      const expected = warning ? ["c1", "report"] : ["c1"];
      const warnings = warning ? [file + " " + warning + ". The file is still open."] : [];
      expect(json.backlog.map((item: { slug: string }) => item.slug).sort()).toEqual(expected);
      expect(board.cards?.open.map(item => item.slug).sort()).toEqual(expected);
      expect(json.warnings ?? []).toEqual(warnings);
      expect(board.cards?.warnings).toEqual(warnings);
      for (const line of warnings) {
        expect(renderBoard(board)).toContain(line);
        expect(table()).toContain(line);
      }
    } finally {
      tree.cleanup();
    }
    const current = docsOf(body);
    const choices = upkeepChoices(current, view, new Map(), now);
    const batch = upkeepBatch(view, choices);
    expect(batch.ops).toBeEmpty();
    const { files: edits, pending, imported } = archiveFiles(gitAt("/scratch", runner), current, view, batch.prior);
    expect(imported).toEqual(log ? ["c1"] : []);
    return { edits, reason: pending[0]?.reason };
  };
  expect(retry(text.replace("12345678901", "12345678902"), history, "differs from c1")).toEqual({ edits: [], reason: "source changed since c1" });
  expect(retry(text, "", "cannot prove original import c1")).toEqual({ edits: [], reason: "cannot prove original import c1" });
  expect(retry(text, history).edits).toEqual([{
    name: "report.md", remove: file, file: dir + "_closed/report-2.md",
    text: text.replace("---\n  Build", "resolution: card c1\n---\n  Build"),
  }]);
});

test("a duplicate or unreadable backlog origin blocks a second import and archive", () => {
  const docs = committedDocs("a".repeat(40), new Map([[dir + "a.md", text], [dir + "b.md", text]]));
  const view = viewOf({
    "cards/0/c1.json": cardDoc({ id: "c1" }), "cards/0/c2.json": cardDoc({ id: "c2" }),
    "sources/c1/a.json": sourceDoc({ card: "c1", app: "backlog", ref: dir + "a.md" }),
    "sources/c2/a.json": sourceDoc({ card: "c2", app: "backlog", ref: dir + "a.md" }),
    "sources/c3/a.json": { card: "c3", role: "origin", app: "backlog", ref: dir + "b.md" },
  });
  const batch = upkeepBatch(view, upkeepChoices(docs, view, new Map(), now));
  expect(batch.ops).toEqual([]);
  expect(batch.prior).toEqual([]);
  expect(batch.stayed.map(row => row.spec)).toEqual(["a.md", "b.md"]);
});
