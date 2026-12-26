import { expect, test } from "bun:test";
import { listCommand } from "../commands/list";
import { projectOf } from "../hub/project-id";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { rememberUpkeep, takeUpkeep } from "../plan/upkeep-notice";
import { recordEvents } from "../record/event-rules";
import { storeStep } from "../record/confirmed";
import { hubFolder, valueOf } from "./hub-fixture";

test("a confirmed batch is heard once across restart, independently of pending banners", () => {
  using home = hubFolder();
  const hub = home.open();
  const events = recordEvents("p", { subject: "record: moved file plans to the board", person: "Pat",
    paths: ["specs/a/spec.json", "specs/a/phases/1.json", "specs/a/phases/2.json", "specs/b/spec.json"] });
  valueOf(storeStep(hub, "p", { from: undefined, tip: "new", documents: { all: true, changes: [] }, events, landed: [] }));
  const pending = [{ spec: "b", reason: "protected branch" }];
  const stayed = [{ spec: "c", reason: "claimed" }];
  rememberUpkeep(hub, "p", { moved: ["a", "b"], finished: [], stayed, pending });
  expect(takeUpkeep(hub, "other")).toBeUndefined();
  const second = home.open();
  const first = takeUpkeep(second, "p");
  expect(first).toContain("2 specs");
  expect(first).toContain("c (claimed)");
  expect(first).toContain("b (protected branch)");
  expect(takeUpkeep(hub, "p")).toBeUndefined();
  rememberUpkeep(second, "p", { moved: [], finished: [], stayed, pending });
  expect(takeUpkeep(hub, "p")).toBeUndefined();
  rememberUpkeep(second, "p", { moved: [], finished: ["b"], stayed, pending: [] });
  expect(takeUpkeep(hub, "p")).toContain("1 banner");
});

test("delayed confirmation without a running mover is delivered once, one count per spec", () => {
  using home = hubFolder();
  const hub = home.open();
  const events = recordEvents("p", { subject: "record: moved file plans to the board", person: "Pat",
    paths: ["specs/a/spec.json", "specs/a/phases/1.json", "specs/a/phases/2.json"] });
  valueOf(storeStep(hub, "p", { from: undefined, tip: "new", documents: { all: true, changes: [] }, events, landed: [] }));
  expect(takeUpkeep(hub, "p")).toContain("1 spec");
  expect(takeUpkeep(hub, "p")).toBeUndefined();
});

test("a late sync after the mover already reported the same landing stays quiet", () => {
  using home = hubFolder();
  const hub = home.open();
  rememberUpkeep(hub, "p", { moved: ["a"], finished: [], stayed: [], pending: [] });
  expect(takeUpkeep(hub, "p")).toContain("1 spec");
  const events = recordEvents("p", { subject: "record: moved file plans to the board", person: "Pat", paths: ["specs/a/spec.json"] });
  valueOf(storeStep(hub, "p", { from: undefined, tip: "new", documents: { all: true, changes: [] }, events, landed: [] }));
  expect(takeUpkeep(hub, "p")).toBeUndefined();
});

test("only a human list consumes a report, after a restart", async () => {
  using home = hubFolder();
  const old = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  try {
    const common = home.root + "/.git";
    const runner = stubRunner([
      [["git", "remote", "get-url", "origin"], { stdout: "/origin" }],
      [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: common }],
    ]);
    const project = projectOf("/origin", common).id;
    rememberUpkeep(home.open(), project, { moved: ["a"], finished: [], stayed: [], pending: [] });
    const list = (...args: string[]) => listCommand(home.root, ["table", ...args], {
      runner, asyncRunner: asyncStubRunner([]), env: {}, now: new Date(), claudeHome: home.root,
    });
    expect(await list("--json")).not.toContain("Moved to the board");
    expect(await list("--local")).not.toContain("Moved to the board");
    expect(await list()).toContain("Moved to the board: 1 spec.");
    expect(await list()).not.toContain("Moved to the board");
  } finally { process.env.SPEC_HUB = old; }
});

test("confirmed backlog counts survive a restart and late sync separately from archive problems", () => {
  using home = hubFolder();
  const hub = home.open();
  const report = { moved: [], finished: [], pending: [], stayed: [], imported: ["c1", "c2"],
    archives: [{ spec: "more.md", reason: "source changed since c2" }] };
  rememberUpkeep(hub, "p", report);
  const first = takeUpkeep(home.open(), "p");
  expect(first).toContain("2 old ideas");
  expect(first).toContain("more.md (source changed since c2)");
  const events = recordEvents("p", { subject: "record: import backlog files", person: "Pat", imported: ["c1", "c2", "c3"],
    paths: ["cards/0/c1.json", "sources/c1/a.json", "cards/0/c2.json", "sources/c2/a.json", "cards/0/c3.json", "sources/c3/a.json"] });
  valueOf(storeStep(hub, "p", { from: undefined, tip: "new", documents: { all: true, changes: [] }, events, landed: [] }));
  rememberUpkeep(hub, "p", report);
  expect(takeUpkeep(hub, "p")).toBe("Moved to the board: 1 old idea.");
  expect(takeUpkeep(hub, "p")).toBeUndefined();
});
