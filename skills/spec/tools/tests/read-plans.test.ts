import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { stagesOf } from "../plan/work-left";
import { RECORD_LAYOUT } from "../record/layout";
import { fromHub } from "../workspaces/clone-hub";
import type { Runner } from "../core/run";
import { phaseDocPath, prDocPath, specDocPath } from "../plan/kinds";
import { readLocalPlans, readPlansAt } from "../plan/read-plans";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { storeMergedPull } from "./merged-pull";
import { joinedDocs, phaseDoc, prDoc, specDoc, task } from "./record-factories";
import { gitStub, stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const NOW = new Date("2026-11-13T12:00:00Z");
const origin = () => stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "/origin" }]]);
const NO_GIT: Runner = {
  run(argv) {
    throw new Error(`no git expected, got: ${argv.join(" ")}`);
  },
};

let tree: Tree;
afterEach(() => tree.cleanup());

function boardOn(): string {
  tree = createTree("read-plans-");
  tree.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  return tree.root;
}

function joinedAlpha() {
  const record = fakeRecord();
  seedRecord(record, { [specDocPath("alpha")]: specDoc({ name: "alpha", phases: ["1"] }), [phaseDocPath("alpha", "1")]: phaseDoc({ id: "1" }) });
  return { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) };
}

describe("plan reads through the command's seams", () => {
  test("a one-spec command reads the joined plan from the injected record", () => {
    const plans = readPlansAt(boardOn(), { runner: origin(), seams: joinedAlpha() }, NOW);
    expect(plans.record.kind).toBe("read");
    expect(plans.isJoined("alpha")).toBe(true);
  });

  test("a plan reader never resolves the sender or change queue", () => {
    const { recordPorts } = joinedAlpha();
    const seams = {
      get startSender(): never { throw Error("sender requested"); },
      recordPorts: () => ({ ...recordPorts(), get changes(): never { throw Error("queue requested"); } }),
    };
    expect(readPlansAt(boardOn(), { runner: origin(), seams }, NOW).joined("alpha")?.phases[0]?.id).toBe("1");
  });

  test("a shared read does not silently populate a cold checkout", () => {
    const seams = joinedAlpha();
    readPlansAt(boardOn(), { runner: origin(), seams }, NOW);
    expect(readLocalPlans(tree.root, { runner: origin(), seams }, NOW).isJoined("alpha")).toBe(false);
  });

  test("the board's reader knows from the hub when a PR was merged, so work of the same day is new", () => {
    boardOn();
    const late = phaseDoc({ id: "1", pr: "A", tasks: [task({ done: true, doneAt: "2026-11-12T18:00:00Z", evidence: "0651e4e on origin/feat/alpha-pr-a" })] });
    const merged = prDoc({ branch: "feat/alpha-pr-a", number: 7, state: "merged", mergedAt: "2026-11-12", mergedSha: "merge" });
    const record = fakeRecord(), runner = gitStub({ commonDir: join(tree.root, ".git") });
    seedRecord(record, { ...joinedDocs("alpha", [late], { layout: RECORD_LAYOUT }), [prDocPath("alpha", "A")]: merged });
    const stage = () => stagesOf("alpha", readPlansAt(tree.root, { runner, seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } }, NOW)).get("1");
    expect(stage()).toBe("merged");
    fromHub(gitAt(tree.root, runner), (hub, project) => storeMergedPull(hub, project, "feat/alpha-pr-a", "merge", "h1", "2026-11-12T17:00:00Z"));
    expect(stage()).toBe("built");
  });

  test("seams with no record port read the files only and never ask git", () => {
    const plans = readPlansAt(boardOn(), { runner: NO_GIT, seams: { recordPorts: () => undefined } }, NOW);
    expect(plans.record.kind).toBe("none");
    expect(plans.isJoined("alpha")).toBe(false);
  });
});
