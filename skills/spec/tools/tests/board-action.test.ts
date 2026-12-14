import { afterEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import type { ManagedBoardDeps } from "../commands/managed-board";
import { phaseDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { boardActionRoute, resolveTaskEdit, runBoardAction, type TaskEditScope } from "../runtime/codex/board-action";
import { sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import { fakeCheckout } from "./command-deps";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, sessionDoc, specDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, withSettings, type Tree } from "./tree";

const generation = crypto.randomUUID();
const pin = { generation, expectedTip: "a".repeat(40) };
const spec = specDoc({ name: "alpha", phases: ["1", "2"], layout: RECORD_LAYOUT });
const plan = { spec, phases: [phaseDoc(), phaseDoc({ id: "2" })] };
const edit = ["update", "alpha", "edit", "Do the thing", "Review the change"];
const scoped = [...edit, "--from", "1"];
const operation: TaskEditScope["operation"] = {
  action: "plan", command: "task", ...pin,
  intent: { action: "edit", spec: "alpha", phase: "1", task: "1.1", text: "Review the change" },
};

function resolve(argv: string[]) {
  const request = boardActionRoute(argv);
  return request && resolveTaskEdit(request, plan, pin);
}

test("a scoped edit resolves the task despite identical text in the other phase", () => {
  expect(resolve(scoped)).toEqual(operation);
  expect(resolve(edit)).toBeUndefined();
});

test("a unique text selector resolves without a phase", () => {
  const request = boardActionRoute(edit);
  expect(request && resolveTaskEdit(request, { spec: specDoc({ name: "alpha" }), phases: [phaseDoc()] }, pin)).toEqual(operation);
});

const now = () => new Date("2026-12-12T12:00:00Z");
const actor = { ref: claimant, host: hostname() };
const registration = sessionDoc({ ...actor, spec: "alpha", planVersion: 1, who: "spec-tests" });
let tree: Tree | undefined;
afterEach(() => {
  tree?.cleanup();
  tree = undefined;
});

function fixture(stamp: SessionDoc | null = registration) {
  tree = createTree("board-action-");
  withSettings(tree);
  const cwd = tree.root;
  const checkout = fakeCheckout({ commonDir: join(cwd, ".git") });
  const expectedTip = seedRecord(checkout.record, {
    [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs("alpha", plan.phases, spec),
    ...(stamp && { [sessionDocPath(claimant)]: stamp }),
  });
  const deps: ManagedBoardDeps = {
    ...checkout, now, own: claimant, env: { CODEX_THREAD_ID: claimant.id },
    installations: [claudeSource, claimant.source].map(source => ({
      source, candidate: { root: cwd, version: "test", revision: "sha256:" + "1".repeat(64) },
    })),
    inspectCandidate() { throw Error("unexpected writer inspection"); },
    async refreshSessions() { throw Error("unexpected writer refresh"); },
  };
  const reviews: TaskEditScope[] = [];
  const send = (argv = scoped) => runBoardAction(argv, { cwd, generation, expectedTip }, async scope => {
    reviews.push(scope);
    return { ok: false, reason: "declined" };
  }, deps);
  return { ...checkout, tree, deps, send, reviews, expectedTip };
}

test("malformed requests and other command families never read the board or ask for approval", async () => {
  const { send, runner, reviews, record } = fixture();
  for (const args of [["reply", "board"], ["join", "alpha"], ["update", "alpha", "move", "a", "b"],
    [...edit, "--from"], [...scoped, "--yes"], [...edit.slice(0, 4), "bad\0text"], [...edit.slice(0, 4), "\ud800"]]) {
    expect((await send(args)).ok).toBeFalse();
  }
  expect(reviews).toBeEmpty();
  expect(runner.calls).toBeEmpty();
  expect(record.fetches).toBe(0);
});

for (const [reason, stamp] of [
  ["missing registration", null], ["another machine", { ...registration, host: "other-" + actor.host }],
  ["different Git author", { ...registration, who: "unrelated" }],
  ["other spec", { ...registration, spec: "beta" }], ["different session", { ...registration, ref: { ...claimant, id: "peer" } }],
] as const) {
  test(reason + " prevents approval", async () => {
    const { send, reviews, expectedTip, record } = fixture(stamp);
    const result = await send();
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("registration");
    expect(reviews).toBeEmpty();
    expect(record.tip).toBe(expectedTip);
  });
}

test("a refused queue item prevents approval even when no overlay is pending", async () => {
  const { send, reviews, tree } = fixture();
  tree.write(".git/spec-board/outbox/1.json", JSON.stringify({
    command: "task", args: {}, n: 1, queuedAt: now().toISOString(), refused: "conflict",
  }));
  expect((await send()).ok).toBeFalse();
  expect(reviews).toBeEmpty();
});

test("conflicting native identity stops before reading the board", async () => {
  const { send, deps, reviews, record } = fixture();
  deps.env = { CODEX_THREAD_ID: "different" };
  expect((await send()).ok).toBeFalse();
  expect(record.fetches).toBe(0);
  expect(reviews).toBeEmpty();
});

test("an incomplete plan cannot turn an ambiguous selector into a unique one", async () => {
  const { deps, tree, record } = fixture();
  const expectedTip = seedRecord(record, { [phaseDocPath("alpha", "2")]: {} });
  let prompted = false;
  const result = await runBoardAction(edit, { cwd: tree.root, generation, expectedTip }, async () => {
    prompted = true;
    return { ok: false, reason: "unexpected approval" };
  }, deps);
  expect(result.ok).toBeFalse();
  expect(prompted).toBeFalse();
});

test("denied approval leaves the live tip intact and cached plans cannot prompt again", async () => {
  const { send, reviews, expectedTip, record, tree } = fixture();
  const result = await send();
  expect(result.ok).toBeFalse();
  if (!result.ok) expect(result.reason).toContain("Confirm");
  expect(reviews).toEqual([{
    actor, cwd: tree.root, who: "spec-tests", planVersion: 1, previousText: "Do the thing",
    operation: { ...operation, expectedTip },
  }]);
  record.offline = true;
  expect((await send()).ok).toBeFalse();
  expect(reviews).toHaveLength(1);
  expect(record.tip).toBe(expectedTip);
});
