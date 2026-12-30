import { expect, test } from "bun:test";
import { addCard } from "../commands/card/add";
import { specStatusCommand } from "../commands/spec-status";
import { fakeCheckout, fieldWriteDeps } from "./command-deps";
import { withCommits } from "./committed-tree";
import { docOf, seedRecord } from "./fake-record";
import { cardDoc } from "./record-factories";
import { publishedBranch, stubRunner } from "./stub-runner";
import { createTree, withSettings } from "./tree";

const tip = "a".repeat(40);
const path = "docs/specs/prep/CLAUDE.md";

function project(status = "active") {
  const tree = createTree();
  withSettings(tree);
  tree.spec("prep", { "CLAUDE.md": "---\nstatus: draft\n---" });
  const { runner, write } = withCommits(stubRunner([
    ...publishedBranch("main", tip),
    [["git", "hash-object"], { stdout: "blob" }],
    [["git", "read-tree"], {}], [["git", "update-index"], {}],
    [["git", "write-tree"], { stdout: "tree" }], [["git", "commit-tree"], { stdout: tip }],
    [["git", "push"], { stdout: " \tcommit:refs/heads/main\tupdated" }],
    [["git", "symbolic-ref", "--short"], { stdout: "origin/main" }],
    [["git", "rev-parse", "--show-prefix"], {}],
    // Whoever publishes takes the turn of this project first.
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: tree.root }],
  ]));
  withSettings({ write: (path, text) => write(tip, path, text) });
  if (status) write(tip, path, `---\nstatus: ${status}\n---\n# Published`);
  const { seams, record } = fakeCheckout({ commonDir: tree.root });
  seedRecord(record, { "cards/0/c1.json": cardDoc({ id: "c1", status: "done", coveredBy: ["prep"], closed: { by: "A", at: "2026-12-26", why: "sent" } }) });
  const publishing = { run: (...args: Parameters<typeof runner.run>) => {
    if (args[0].slice(1, 3).join(" ") === "remote get-url") return { code: 0, stdout: tree.root, stderr: "" };
    const result = runner.run(...args);
    if (args[0][1] === "push") write(tip, path, "---\nstatus: active\n---\n# Published");
    return result;
  } };
  const deps = fieldWriteDeps({ runner: publishing, seams });
  const prep = (work = "design") => addCard(tree.root, ["Work", "--quote", "My request", "--app", "codex", "--cover", "prep", "--if-uncovered", "--work", work], deps, "card add");
  return { record, prep, reopen: () => specStatusCommand(tree.root, ["prep", "active"], publishing, deps), [Symbol.dispose]: tree.cleanup };
}

test("prep replaces ended coverage once, even before its folder is published", async () => {
  using mac = project("");
  const before = mac.record.tip;
  expect(await mac.prep("ask")).toContain("cannot be a card kind");
  expect(mac.record.tip).toBe(before);
  expect(await mac.prep()).toContain("c2 added");
  expect(docOf(mac.record, "sources/c2/a.json")).toMatchObject({ quote: "My request" });
  const added = mac.record.tip;
  expect(await mac.prep("setup")).toContain("c2 already covers prep");
  expect(mac.record.tip).toBe(added);
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ tags: ["Work: design"], coveredBy: ["prep"] });
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});

test("reopening a file plan checks coverage after main accepts the change", async () => {
  using mac = project("done");
  expect(await mac.reopen()).toContain("prep is active");
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["prep"] });
});

test("a file reopen retries interrupted coverage against the published spec even if already active", async () => {
  using mac = project();
  mac.record.nextPush = "turned down";
  expect(await mac.reopen()).toContain("protected ref");
  expect(docOf(mac.record, "cards/0/c2.json")).toBeUndefined();
  expect(await mac.reopen()).toContain("c2");
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ title: "Published", coveredBy: ["prep"] });
  const before = mac.record.tip;
  await mac.reopen();
  expect(mac.record.tip).toBe(before);
});

test("a concurrent covering card wins a file reopen without a guessed number", async () => {
  using mac = project();
  const other = cardDoc({ id: "c2", coveredBy: ["prep"], title: "Other" });
  mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { "cards/0/c2.json": other });
  expect(await mac.reopen()).not.toContain("c2");
  expect(docOf(mac.record, "cards/0/c2.json")).toEqual(other);
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});
