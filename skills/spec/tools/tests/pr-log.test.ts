import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { PR_LOG_USAGE, prLog } from "../commands/pr/log";
import type { Runner } from "../core/run";
import { gitAt, stateDir } from "../core/git";
import { appendEvent, babysitLogger, parseEvents, readEvents, renderTimeline, type BabysitEvent } from "../pr/babysit/log";
import { createTree, type Tree } from "./tree";
import { prView } from "./pr-factories";
import { matchesWorkerPr } from "../runtime/codex/ordinary-crew";
import { gitStub, routeGh, strictRunner, stubRunner, type CannedRuns } from "./stub-runner";

const ZONE = "America/Los_Angeles";

test("a babysitter ahead of its PR can inspect and annotate the timeline without certifying a push", () => {
  const tree = { branch: "feat/alpha-pr-a", head: "b".repeat(40) };
  const pr = prView({ number: 123, headRefName: tree.branch, headRefOid: "a".repeat(40) });
  const git = gitAt("/repo", stubRunner([
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", pr.headRefOid, tree.head], {}],
  ]));
  const note = ["pr", "log", "123", "--add", "Tests fixed locally"];
  expect(matchesWorkerPr(git, tree, note, pr)).toBeTrue();
  expect(matchesWorkerPr(git, tree, ["pr", "log", "#123"], pr)).toBeTrue();
  for (const change of [{ number: 456 }, { state: "CLOSED" }, { headRefName: "feat/other" }, { headRefOid: "c".repeat(40) }])
    expect(matchesWorkerPr(git, tree, note, { ...pr, ...change })).toBeFalse();
  for (const args of [["log", "123", "--pushed"], ["log", "123", "--start", "alpha", "--group", "A"],
    ["log", "123", "--add", "x", "--pushed"], ["rerun", "123"], ["hold", "123"], ["merge", "123"]])
    expect(matchesWorkerPr(git, tree, ["pr", ...args], pr)).toBeFalse();
  expect(matchesWorkerPr(git, tree, ["pr", "log", "123", "--pushed"], { ...pr, headRefOid: tree.head })).toBeTrue();
});

const start: BabysitEvent = { at: "2026-10-11T04:06:00Z", event: "babysit-start", spec: "fast-parallel-backend-tests", group: "B" };
const timeline: BabysitEvent[] = [
  start,
  { at: "2026-10-11T04:06:30Z", event: "opened", sha: "1a2b3c4", detail: "ready · head 1a2b3c4" },
  { at: "2026-10-11T04:16:04Z", event: "red", sha: "1a2b3c4", detail: "E2E Tests failed (9m03s)" },
  { at: "2026-10-11T04:18:00Z", event: "note", detail: "test failure · ours" },
  { at: "2026-10-11T04:31:00Z", event: "pushed", sha: "5e6f7a8", detail: "5e6f7a8 · fix: reset the simulated reader between specs" },
  { at: "2026-10-11T04:45:00Z", event: "rerun", detail: "Backend Tests · attempt 2 of 3 · run 3787" },
  { at: "2026-10-11T04:58:00Z", event: "merged", sha: "9b0c1d2", detail: "merge · 9b0c1d2" },
];

describe("parseEvents", () => {
  test("reads one event per line and counts the lines it can't read", () => {
    const lines = [JSON.stringify(timeline[0]), "{not json", JSON.stringify({ at: "2026-10-11T04:07:00Z", event: "exploded" }), JSON.stringify({ event: "green" }), "", JSON.stringify(timeline[1])];
    expect(parseEvents(lines.join("\n"))).toEqual({ events: [timeline[0]!, timeline[1]!], skipped: 3 });
  });

  test("drops optional fields that are not strings", () => {
    expect(parseEvents(`${JSON.stringify({ at: "2026-10-11T04:07:00Z", event: "note", detail: 7 })}\n`)).toEqual({
      events: [{ at: "2026-10-11T04:07:00Z", event: "note" }],
      skipped: 0,
    });
  });
});

describe("renderTimeline", () => {
  test("header from the latest babysit-start, one local-time line per event", () => {
    expect(renderTimeline(921, { events: timeline, skipped: 0 }, ZONE)).toBe(
      [
        "PR #921 babysit · B · fast-parallel-backend-tests · started 21:06 · 1 rerun · 1 fix push",
        "21:06 babysit-start",
        "21:06 opened · ready · head 1a2b3c4",
        "21:16 red · E2E Tests failed (9m03s)",
        "21:18 note · test failure · ours",
        "21:31 pushed · 5e6f7a8 · fix: reset the simulated reader between specs",
        "21:45 rerun · Backend Tests · attempt 2 of 3 · run 3787",
        "21:58 merged · merge · 9b0c1d2",
      ].join("\n"),
    );
  });

  test("counts reruns and pushes since the latest babysit-start only", () => {
    const again: BabysitEvent = { at: "2026-10-11T05:00:00Z", event: "babysit-start", spec: "fast-parallel-backend-tests", group: "B" };
    const pushed: BabysitEvent = { at: "2026-10-11T05:10:00Z", event: "pushed", sha: "aaaaaaa" };
    const header = renderTimeline(921, { events: [...timeline, again, pushed, pushed], skipped: 0 }, ZONE).split("\n")[0];
    expect(header).toBe("PR #921 babysit · B · fast-parallel-backend-tests · started 22:00 · 0 reruns · 2 fix pushes");
  });

  test("a log spanning days marks each new day", () => {
    const late: BabysitEvent = { at: "2026-10-11T06:59:00Z", event: "waiting", detail: "26 checks" };
    const next: BabysitEvent = { at: "2026-10-11T07:01:00Z", event: "green" };
    expect(renderTimeline(921, { events: [late, next], skipped: 0 }, ZONE).split("\n")).toEqual([
      "PR #921 babysit log · no babysit started",
      "2026-10-10",
      "23:59 waiting · 26 checks",
      "2026-10-11",
      "00:01 green",
    ]);
  });

  test("says how many lines it skipped", () => {
    expect(renderTimeline(921, { events: [start], skipped: 2 }, ZONE).split("\n").at(-1)).toBe("skipped 2 malformed lines");
  });

  test("an empty log is one line", () => {
    expect(renderTimeline(921, { events: [], skipped: 0 }, ZONE)).toBe("PR #921: no babysit log on this machine");
    expect(renderTimeline(921, { events: [], skipped: 1 }, ZONE)).toBe("PR #921: no babysit log on this machine · skipped 1 malformed line");
  });
});

describe("appendEvent and readEvents", () => {
  let tree: Tree;
  afterEach(() => tree.cleanup());

  test("one jsonl file per PR, created on first append", () => {
    tree = createTree("spec-babysit-");
    const dir = join(tree.root, "babysit");
    expect(readEvents(dir, 921)).toEqual({ events: [], skipped: 0 });
    appendEvent(dir, 921, timeline[0]!);
    appendEvent(dir, 921, timeline[1]!);
    appendEvent(dir, 922, timeline[2]!);
    appendFileSync(join(dir, "pr-921.jsonl"), "garbage\n");
    expect(readEvents(dir, 921)).toEqual({ events: [timeline[0]!, timeline[1]!], skipped: 1 });
    expect(readEvents(dir, 922).events).toEqual([timeline[2]!]);
  });
});

describe("pr log", () => {
  let tree: Tree | undefined;
  afterEach(() => { tree?.cleanup(); tree = undefined; });
  const at = new Date("2026-10-11T04:18:00Z");
  const noCommands = strictRunner([]);

  test("no target is the current branch's PR", () => {
    tree = createTree("spec-pr-log-branch-");
    const checkout = gitStub({ commonDir: join(tree.root, ".git") });
    const withGh = (canned: CannedRuns): Runner => routeGh(stubRunner(canned), checkout);
    const runner = withGh([[["gh", "pr", "view"], { stdout: JSON.stringify(prView({ number: 930 })) }]]);
    expect(prLog(tree.root, ["--add", "stopped by hand"], runner, at)).toBe("PR #930: note added");
    expect(prLog(tree.root, ["930"], checkout, at, ZONE)).toContain("21:18 note · stopped by hand");
    expect(prLog(tree.root, [], withGh([[["gh", "pr", "view"], { code: 1, stderr: "no pull requests found" }]]), at)).toBe("pr log: no pull requests found");
  });

  test("--start needs its group, and one write per call", () => {
    expect(prLog("/nowhere", ["921", "--start", "x"], noCommands, at)).toBe("pr log: --start needs --group <group>");
    expect(prLog("/nowhere", ["921", "--pushed", "--add", "n"], noCommands, at)).toBe("pr log: one of --add, --start, --pushed, --stopped per call");
  });

  test("refuses an empty note and unknown flags", () => {
    expect(prLog("/nowhere", ["921", "--add", " "], noCommands, at)).toBe("pr log: --add needs the note's text");
    expect(prLog("/nowhere", ["921", "--tail"], noCommands, at)).toBe(`usage: ${PR_LOG_USAGE}`);
  });
});

describe("babysitLogger", () => {
  let tree: Tree;
  afterEach(() => tree.cleanup());

  test("stamps each event and appends it to the clone's shared log", () => {
    tree = createTree("spec-babysit-logger-");
    const git = gitAt(tree.root, gitStub({ commonDir: join(tree.root, ".git") }));
    babysitLogger(git, () => new Date("2026-10-11T04:58:00Z"))(921, { event: "merged", sha: "9b0c1d2", detail: "merge · 9b0c1d2" });
    const dir = stateDir(git, "babysit");
    expect(dir.ok && readEvents(dir.value, 921).events).toEqual([{ at: "2026-10-11T04:58:00.000Z", event: "merged", sha: "9b0c1d2", detail: "merge · 9b0c1d2" }]);
  });
});
