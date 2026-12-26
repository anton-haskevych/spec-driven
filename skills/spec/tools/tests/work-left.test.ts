import { expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import { renderBoard } from "../board/render";
import { renderStatusTable } from "../context/status-table";
import { phaseState } from "./factories";
import { contextPack } from "../commands/context";
import { portfolioTable } from "../commands/list";
import { loadNodes } from "../graph/nodes";
import { planSourceOf } from "../plan/read-plans";
import { boardInputs, NOW } from "./board-factories";
import { contextDeps, createContextFixture } from "./context-fixture";
import { STUB_ORIGIN, stubRunner } from "./stub-runner";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";

const day = "2026-12-20";

test("file work keeps its ticks and needs release evidence for built and live", () => {
  const state = { spec: { name: "studio", dir: "/studio" }, hasProgress: true, phases: [
    phaseState({ id: "1", done: true, deployed: true }),
    phaseState({ id: "2", code: false, work: "ask" }),
    phaseState({ id: "3", code: false, work: "setup" }),
    phaseState({ id: "4", code: false, work: "setup" }),
  ] };
  expect(renderStatusTable(state)).toEndWith("studio · built and live · left: set up 2, ask 1");
  state.phases[0]!.deployed = false;
  expect(renderStatusTable(state)).toEndWith("studio · left: set up 2, ask 1");
});

test.each([false, true])("one board snapshot gives status, resume, focus and list the same remaining work (check: %s)", async withCheck => {
  const fixture = createContextFixture();
  try {
    fixture.write("../_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
    const record = fakeRecord();
    const runner = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: STUB_ORIGIN }]]);
    const deps = contextDeps({ runner, seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
    const tasks = [task({ done: true })];
    const docs = joinedDocs("checkout", [
      phaseDoc({ id: "1", work: "ask", code: false, title: "Contacts" }),
      phaseDoc({ id: "2", work: "setup", code: false }),
      phaseDoc({ id: "3", work: "design", code: false }),
      phaseDoc({ id: "4", code: false }),
      phaseDoc({ id: "5", deployed: day, tasks }),
      phaseDoc({ id: "6", tasks, merges: [{ number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] }] }),
      phaseDoc({ id: "7", tasks }),
      phaseDoc({ id: "8", deployed: day }),
      ...(withCheck ? [phaseDoc({ id: "9", work: "check", code: false })] : []),
    ], { layout: 8, status: "active", focus: "must" });
    seedRecord(record, docs);
    const plans = planSourceOf({ kind: "read", view: viewOf(docs), live: true });
    const nodes = loadNodes(fixture.project, plans);
    const states = new Map([...nodes].map(([name, node]) => [name, plans.state(node.spec)]));
    const board = buildBoard(boardInputs([], { plans, nodes, states }), NOW);
    const expected = withCheck
      ? "left: code 1, design 1, set up 1, check 1, ask 1, no code 1 · awaiting merge 1 · awaiting release 1"
      : "left: code 1, design 1, set up 1, ask 1, no code 1 · awaiting merge 1 · awaiting release 1";
    for (const mode of ["status", "resume"] as const) {
      const pack = await contextPack(fixture.project, { mode, name: "checkout" }, deps);
      expect(pack).toContain("board record on");
      expect(pack).toContain("checkout · " + expected);
      expect(pack).toContain("1 — Contacts · ask");
      expect(pack).toContain("✅ live");
      expect(pack).toContain("🟣 merged · awaiting release");
    }
    expect(renderBoard(board, { lane: "blocked" })).toMatch(/checkout · 6 +merged · awaiting release/);
    expect(renderBoard(board, { lane: "focus" })).toContain(expected);
    expect(portfolioTable(fixture.project, [], day, plans)).toContain(expected);
    expect(JSON.parse(portfolioTable(fixture.project, ["--json"], day, plans)).specs[0].left).toBe(expected);
  } finally { fixture.cleanup(); }
});
