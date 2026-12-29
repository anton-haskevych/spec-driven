import { afterEach, describe, expect, test } from "bun:test";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { readLocalPlans, readPlansAt } from "../plan/read-plans";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { phaseDoc, specDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";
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

  test("seams with no record port read the files only and never ask git", () => {
    const plans = readPlansAt(boardOn(), { runner: NO_GIT, seams: { recordPorts: () => undefined } }, NOW);
    expect(plans.record.kind).toBe("none");
    expect(plans.isJoined("alpha")).toBe(false);
  });
});
