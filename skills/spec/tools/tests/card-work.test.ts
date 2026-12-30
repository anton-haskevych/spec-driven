import { blobVersion } from "../record/document";
import { specFiles } from "./join-fixtures";
import { joinedDocs, phaseDoc, task, cardDoc, sourceDoc } from "./record-factories";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { readCardDoc } from "../cards/card-doc";
import { checkedTable } from "../commands/list";
import { readPlansAt } from "../plan/read-plans";
import { cardCommand } from "../commands/card";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { SETTINGS_FILE } from "../playbook/settings";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { withCommits } from "./committed-tree";
import { docOf, fakeChanges, seedRecord } from "./fake-record";
import { fetchMain } from "./pin-default";
import { createTree, JOINED_STUB, withSettings, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

const path = "cards/0/c1.json";
const add = ["add", "Switch on", "--quote", "Enable it", "--app", "codex"];

function board(env = {}) {
  withSettings(tree);
  const tip = "a".repeat(40);
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git"), answers: [...fetchMain(tip), [["git", "rev-parse", "--show-prefix"], {}]] });
  const { runner: committed, write } = withCommits(checkout.runner);
  // The committed files helper hides origin. This checkout reads the shared board.
  const runner = { run(...args: Parameters<typeof committed.run>) {
    if (args[0][1] === "log" && args[0].includes("--diff-filter=A")) {
      const added = [...checkout.record.commits.values()].find(c => c.message.startsWith("record: card add c1"));
      if (added) {
        const trailer = added.message.split("Backlog-Blob: ")[1] ?? "";
        const rows = [...added.files].map(([file, text]) => ":000000 100644 " + "0".repeat(40) + " " + blobVersion(text) + " A\0" + file + "\0");
        return { code: 0, stdout: "\x1erecord: card add c1\x1f" + trailer + "\0\n" + rows.join(""), stderr: "" };
      }
    }
    return args[0][1] === "remote" ? checkout.runner.run(args[0]) : committed.run(...args);
  } };
  write(tip, SETTINGS_FILE, "---\ndocs: main\nboard: { record: on }\n---\n");
  const deps = phaseDeps({ ...checkout, runner, env });
  const table = (...args: string[]) => checkedTable(tree.root, args, "2026-12-26", readPlansAt(tree.root, deps, deps.now()), runner);
  return { table, record: checkout.record, card: (...args: string[]) => cardCommand(tree.root, args, deps) };
}

test("add stores the kind as one tag readable by the strict card reader", async () => {
  const { card, record } = board();
  expect(await card(...add, "--tag", "Area", "--work", "setup")).toContain("c1 added");
  expect(readCardDoc(docOf(record, path)).doc?.tags).toEqual(["Area", "Work: setup"]);
});

test("a card that is added on the remote at once stamps its session too", async () => {
  const { card, record } = board({ CLAUDE_CODE_SESSION_ID: "s3" });
  expect(await card(...add)).toContain("c1 added");
  expect(docOf(record, sessionDocPath(legacyClaudeRef("s3")))).toMatchObject({ who: "spec-tests", branch: "feat/x", mode: "execute" });
  expect(record.commits.size).toBe(1);
});

test("questions, checks and conflicting tags never create a card or origin", async () => {
  const { card, record } = board();
  for (const kind of ["check", "ask"]) expect(await card(...add, "--work", kind)).toContain("card.md");
  expect(await card(...add, "--tag", "wOrK: design", "--work", "setup")).toContain("one work kind");
  expect(record.tip).toBeUndefined();
});

test("ordinary tag edits validate the final set after removals", async () => {
  const { card, record } = board();
  await card(...add, "--work", "code");
  expect(await card("tag", "c1", "Work: check")).toContain("card.md");
  expect(await card("tag", "c1", "WORK: setup")).toContain("one work kind");
  expect(docOf(record, path)).toMatchObject({ tags: ["Work: code"] });
  await card("tag", "c1", "Work: setup", "--remove", "work: code");
  expect(docOf(record, path)).toMatchObject({ tags: ["Work: setup"] });
});

test("a mixed edit repairs legacy tags atomically and respects versions and closure", async () => {
  const { card, record } = board();
  await card(...add);
  seedRecord(record, { [path]: { ...readCardDoc(docOf(record, path)).doc, tags: ["Work: code", "Area", "WORK: ask"] } });
  expect(await card("update", "c1", "--work", "ask")).toContain("card.md");
  expect(await card("update", "c1", "--work", "code", "--if-version", "old")).toContain("changed");
  expect(await card("update", "c1", "--work", "design", "--note", "Draft")).toContain("updated");
  expect(readCardDoc(docOf(record, path)).doc).toMatchObject({ tags: ["Area", "Work: design"], note: "Draft" });
  await card("close", "c1", "Approved");
  expect(await card("update", "c1", "--work", "code")).toContain("closed card");
});

test("a delayed kind change preserves intervening tags and precedes a queued close", async () => {
  const { card, record } = board();
  await card(...add, "--work", "code");
  const original = readCardDoc(docOf(record, path)).doc;
  await card("list");
  await fakeChanges(record).letLeave(() => true);
  record.offline = true;
  expect(await card("update", "c1", "--work", "setup")).toContain("saved here");
  expect(await card("close", "c1", "Enabled")).toContain("saved here");
  const changes = fakeChanges(record);
  expect(changes.waiting()).toMatchObject({ value: [{ command: "cardWork" }, { command: "cardWork" }] });
  record.offline = false;
  seedRecord(record, { [path]: { ...original, tags: ["Area", "Work: design"] } });
  await changes.letLeave(() => true);
  expect(readCardDoc(docOf(record, path)).doc).toMatchObject({ tags: ["Area", "Work: setup"], status: "done" });
});

test("a concurrent kind blocks both a delayed ordinary tag and a mixed edit", async () => {
  const { card, record } = board();
  await card(...add);
  const original = readCardDoc(docOf(record, path)).doc;
  await card("list");
  const changes = fakeChanges(record);
  await changes.letLeave(() => true);
  record.offline = true;
  expect(await card("tag", "c1", "Work: code")).toContain("saved here");
  expect(await card("update", "c1", "--work", "setup", "--title", "Changed")).toContain("saved here");
  record.offline = false;
  const concurrent = { ...original, tags: ["Area", "Work: design"] };
  seedRecord(record, { [path]: concurrent });
  await changes.letLeave(() => true);
  expect(docOf(record, path)).toEqual(concurrent);
});

test("an empty version cannot silently unguard a mixed edit", async () => {
  const { card, record } = board();
  await card(...add);
  expect(await card("update", "c1", "--work", "code", "--title", "Wrong", "--if-version", "")).toContain("refused");
  expect(docOf(record, path)).toMatchObject({ title: "Switch on", tags: [] });
});

test("add accepts a phase that exists only on the joined plan", async () => {
  const { card, record } = board();
  tree.spec("alpha", { "progress.md": "" });
  seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", [phaseDoc({ work: "design", code: false })], { layout: RECORD_LAYOUT }) });
  expect(await card(...add, "--cover", "alpha#1")).toContain("c1 added");
  expect(JSON.parse(await card("list", "--json")).cards[0].work).toEqual(["design"]);
});

test("list derives distinct open work across joined ranges and file covers without changing tags", async () => {
  const { card, record } = board();
  tree.spec("beta", Object.fromEntries(specFiles([
    { id: "1", edges: "work: setup", tasks: ["Enable"] },
    { id: "2", edges: "work: design", done: true, tasks: [["Agree", true]] },
  ])));
  const phases = [
    phaseDoc({ work: "code", tasks: [task({ done: true, evidence: "built" })] }),
    phaseDoc({ id: "2", work: "design", code: false, retired: { reason: "obsolete" } }),
    phaseDoc({ id: "3", work: "design", code: false }),
  ];
  const coveredBy = ["alpha#1-2", "alpha#1", "beta", "unknown"];
  seedRecord(record, {
    [META_PATH]: { layout: BOARD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT }),
    [path]: cardDoc({ id: "c1", coveredBy }),
    "cards/0/c2.json": cardDoc({ id: "c2", coveredBy, tags: ["work: DESIGN"] }),
  });
  const rows = async () => JSON.parse(await card("list", "--json")).cards;
  expect(await rows()).toMatchObject([{ work: ["code", "setup"], card: { tags: [] } }, { work: ["design"] }]);
  expect(await card("list")).toContain("work: code, setup");
  seedRecord(record, { ...joinedDocs("alpha", [{ ...phases[0]!, deployed: "2026-12-01" }], { layout: RECORD_LAYOUT }) });
  expect((await rows())[0].work).toEqual(["setup"]);
});

test("a frozen file list without its board cannot supply a kind", async () => {
  const { card, record } = board();
  const files = specFiles([{ id: "1", tasks: ["Frozen"] }]);
  tree.spec("beta", { ...Object.fromEntries(files), "progress.md": JOINED_STUB + files.get("progress.md") });
  seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, [path]: cardDoc({ id: "c1", coveredBy: ["beta"] }) });
  expect(JSON.parse(await card("list", "--json")).cards[0]).not.toHaveProperty("work");
});

test("work-only and conflicting cards remain visible outside reserved groups in text and JSON", async () => {
  const { card, record } = board();
  const legacy = ["Work: design", "WORK: code"];
  seedRecord(record, {
    [META_PATH]: { layout: BOARD_LAYOUT },
    [path]: cardDoc({ id: "c1", tags: ["Work: setup"] }),
    "cards/0/c2.json": cardDoc({ id: "c2", tags: legacy }),
    "cards/0/c3.json": cardDoc({ id: "c3", tags: ["Area", "work: ask"] }),
  });
  const grouped = await card("list", "--all");
  expect(grouped.split("\n").filter(line => !line.startsWith(" "))).toEqual(["Area", "No tag", "card: 3 cards"]);
  const text = await card("list", "--unranked");
  expect(text).toContain("card: 3 open cards");
  expect(text).toMatch(/c1 .*work: setup/);
  expect(text).toMatch(/c2 .*one work kind.*Work: design, WORK: code/);
  expect(text).toMatch(/c3 .*work: ask.*card.md/);
  expect(await card("list", "--tag", "area")).toContain("work: ask");
  const rows = JSON.parse(await card("list", "--json")).cards;
  expect(rows[0]).toMatchObject({ work: ["setup"], card: { tags: ["Work: setup"] } });
  expect(rows[1]).toMatchObject({ workProblem: expect.stringContaining("one work kind"), card: { tags: legacy } });
  expect(rows[2].workProblem).toContain("work: ask");
});

test("a legacy capture flag writes asked and keeps a promise distinct", async () => {
  const { card, record } = board();
  expect(await card(...add, "--commitment", "idea")).toContain("c1 added (asked)");
  expect(docOf(record, path)).toMatchObject({ commitment: "asked" });
  await card(...add, "--commitment", "promised");
  expect(docOf(record, "cards/0/c2.json")).toMatchObject({ commitment: "promised" });
});

test("retrying an old Codex capture finds its card without rewriting it", async () => {
  const { card, record } = board();
  const ref = "session codex-original";
  const tip = seedRecord(record, {
    [META_PATH]: { layout: BOARD_LAYOUT },
    [path]: cardDoc({ id: "c1", title: "Switch on", commitment: "idea", priority: "p2" }),
    "sources/c1/a.json": sourceDoc({ card: "c1", app: "codex", ref, quote: "Enable it" }),
  });
  expect(await card(...add, "--ref", ref)).toContain("already has card c1");
  expect(record.tip).toBe(tip);
  expect(await card("list")).toContain("c1 · p2 · open — Switch on");
  expect(JSON.parse(await card("list", "--json")).cards[0].card.commitment).toBe("idea");
});

test("prep links an imported card once and can still find it by its old filename, title or number", async () => {
  const { card, table, record } = board();
  tree.write("docs/specs/_backlog/invoices.md", "---\ntitle: Receipts\n---\nPrint two copies\n");
  tree.spec("billing", { "CLAUDE.md": "---\nstatus: prep\n---\n" });
  expect(await card("import", "invoices")).toContain("c1 added");
  const find = (term: string) => {
    const result = table(term, "--json");
    if (!result.ok) throw Error(result.reason);
    return JSON.parse(result.value).backlog.map((item: { slug: string }) => item.slug);
  };
  expect(table()).toMatchObject({ value: expect.stringContaining("Not ranked (1)") });
  expect(find("invoices")).toEqual(["c1"]);
  tree.write("docs/specs/_backlog/invoices.md", "---\ntitle: Receipts\ndue: 2026-12-31\n---\nPrint two copies\n");
  expect(find("invoices").sort()).toEqual(["c1", "invoices"]);
  tree.write("docs/specs/_backlog/invoices.md", "---\ntitle: New wording\n---\nPrint three copies\n");
  expect(table("invoices")).toMatchObject({ value: expect.stringContaining("differs from c1") });
  expect(find("invoices").sort()).toEqual(["c1", "invoices"]);
  tree.write("docs/specs/_backlog/invoices.md", "---\ntitle: Receipts\n---\nPrint two copies\n");
  const tip = record.tip;
  expect(await card("import", "invoices")).toContain("already card c1");
  expect(record.tip).toBe(tip);
  expect(await card("cover", "c1", "billing")).toContain("covered by billing");
  expect(await card("add", "Billing", "--app", "codex", "--quote", "Print", "--if-uncovered", "--cover", "billing")).toContain("c1 already covers");
  for (const term of ["invoices", "Receipts", "c1"]) {
    expect(find(term)).toEqual(["c1"]);
    expect(table(term)).toMatchObject({ value: expect.stringContaining("| c1 |") });
  }
  expect(JSON.parse(await card("list", "--json")).cards).toMatchObject([{ card: { id: "c1", coveredBy: ["billing"] }, origin: { quote: "Print two copies" } }]);
});
