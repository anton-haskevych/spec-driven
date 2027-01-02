import { expect, test } from "bun:test";
import type { Runner } from "../core/run";
import { gitAt } from "../core/git";
import { coverPublishedSpec } from "../plan/published-coverage";
import { SETTINGS_FILE } from "../playbook/settings";
import { docOf, fakeRecord } from "./fake-record";
import { loseRaces, movingMain, upkeepProject } from "./upkeep-project";

const SECOND = "b".repeat(40), THIRD = "c".repeat(40);
const at = "2026-11-13T18:00:00Z";

test("upkeep that loses races asks Git nothing again", async () => {
  const { files, port, run, main } = upkeepProject(["prep"]);
  files.delete("docs/specs/prep/progress.md");
  let gathered = 0;
  loseRaces(port, 3, () => { gathered = main.calls.length; });
  expect((await run()).problem).toBeUndefined();
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ coveredBy: ["prep"] });
  expect(docOf(port, "tags/race-1.json")).toBeDefined();
  expect(gathered).toBeGreaterThan(0);
  expect(main.calls.slice(gathered)).toEqual([]);
});

test("a plan that another computer claimed during a lost race stays in its files", async () => {
  const { port, run, heard } = upkeepProject(["claimed", "idle"]);
  loseRaces(port, 1, () => { heard.claims = [{ spec: "claimed" }]; });
  const report = await run();
  expect(report.moved).toEqual(["idle"]);
  expect(docOf(port, "specs/claimed/spec.json")).toBeUndefined();
  expect(docOf(port, "specs/idle/spec.json")).toBeDefined();
});

test("main that moves while the folders are read stops the write and leaves nothing pending", async () => {
  const { files, port, run, main } = upkeepProject(["old"]);
  const before = port.tip;
  const racing: Runner = { run(argv, options) {
    if (argv.includes("--heads")) main.move(SECOND, files);
    return main.runner.run(argv, options);
  } };
  expect(await run(gitAt("/scratch", racing))).toEqual({ moved: [], finished: [], stayed: [], pending: [], problem: "source or writer changed" });
  expect(port.tip).toBe(before);
});

test("upkeep takes an older main that the hub hears of during the scan for no move", async () => {
  const { port, run, main, heard } = upkeepProject(["old"]);
  heard.main = SECOND;
  const late: Runner = { run(argv, options) {
    if (argv.includes("--heads")) heard.main = THIRD;
    return main.runner.run(argv, options);
  } };
  expect((await run(gitAt("/scratch", late))).moved).toEqual(["old"]);
  expect(docOf(port, "specs/old/spec.json")).toBeDefined();
});

function published() {
  const spec = (title: string, status = "active") => new Map([
    [SETTINGS_FILE, "---\nboard: { record: on }\n---\n"],
    ["docs/specs/prep/CLAUDE.md", `---\nstatus: ${status}\n---\n# ${title}`],
  ]);
  const main = movingMain(spec("First")), port = fakeRecord();
  const heard: { main?: string } = {};
  return { main, port, heard, spec, cover: () => coverPublishedSpec(main.git, "main", port, "prep", at, () => heard.main) };
}

test("the card of a published spec reads main once, however many races it loses", async () => {
  const { main, port, cover } = published();
  let gathered = 0;
  loseRaces(port, 3, () => { gathered = main.calls.length; });
  expect(await cover()).toContain("c1");
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ title: "First", coveredBy: ["prep"] });
  expect(gathered).toBeGreaterThan(0);
  expect(main.calls).toHaveLength(gathered);
});

test("the card follows a main that moved during a lost race", async () => {
  const { main, port, heard, spec, cover } = published();
  loseRaces(port, 1, () => { main.move(SECOND, spec("Second")); heard.main = SECOND; });
  expect(await cover()).toContain("c1");
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ title: "Second" });
});

test("a round that stores an older main late costs the card nothing", async () => {
  const { port, heard, cover } = published();
  loseRaces(port, 1, () => { heard.main = THIRD; });
  expect(await cover()).toContain("c1");
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ title: "First" });
});
