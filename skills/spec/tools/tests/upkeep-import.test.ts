import { expect, test } from "bun:test";
import { committedDocs } from "../core/spec-docs";
import { validateRecordDoc } from "../plan/kinds";
import { upkeepBatch } from "../plan/upkeep-batch";
import { upkeepChoices } from "../plan/upkeep-choices";
import { writeRecord } from "../record/write";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { cardDoc, sourceDoc } from "./record-factories";
import { specFiles } from "./join-fixtures";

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
