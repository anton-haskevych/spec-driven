import { createContextFixture, contextDeps } from "./context-fixture";
import { boardOutput, parseBoardArgs } from "../commands/board";
import { buildRuntimeBoard } from "../board/runtime-board";
import { loadNodes } from "../graph/nodes";
import { planSourceOf } from "../plan/read-plans";
import { tickPlan } from "../plan/ops/tick";
import { boardInputs, NOW } from "./board-factories";
import { runtimeBoardClaim, runtimeInputs } from "./board-runtime-factories";
import { viewOfTexts, type FakeRecord } from "./fake-record";
import { contextPack } from "../commands/context";
import { STUB_ORIGIN, stubRunner } from "./stub-runner";
import { fakeChanges, fakeRecordReadPort } from "./fake-record";
import { fieldPlan } from "../plan/ops/field";
import { specFiles } from "./join-fixtures";
import { expect, test } from "bun:test";
import { publishLive } from "../sync/publish-live";
import { livePlan } from "../plan/ops/live";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { writeRecord } from "../record/write";
import { serializeDoc } from "../record/document";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, sourceDoc, task } from "./record-factories";

const first = { number: 1, head: "a".repeat(40), mergedSha: "b".repeat(40), tasks: ["1.1"] };
const second = { number: 2, head: "c".repeat(40), mergedSha: "d".repeat(40), tasks: ["1.2"], passedGate: "publish" };
const phase = phaseDoc({ tasks: ["1.1", "1.2"].map(id => task({ id, done: true })), merges: [first, second] });
const day = "2026-12-12", path = phaseDocPath("x", "1"), spec = specDocPath("x");
const docs = joinedDocs("x", [phase], { layout: 4, status: "active" });
const ready = new Map([[first.mergedSha, { ...first, policy: "automatic" as const }], [second.mergedSha, { ...second, policy: "gate" as const, gate: "publish" }]]);
const current = () => ({ allowed: ["done"], blocked: new Set<string>() });

test("a gate on PR 2 never covers PR 1 or survives a changed gate policy", () => {
  const view = viewOf(docs);
  const failed = new Map(ready);
  failed.delete(first.mergedSha);
  for (const facts of [failed, new Map(ready).set(second.mergedSha, { ...second, policy: "gate", gate: "new" })]) {
    const result = livePlan(view, facts, day, current)(view);
    expect("ops" in result && result.ops.some(op => op.path === path)).toBeFalsy();
  }
  expect(livePlan(view, ready, day, current)(view)).toMatchObject({ ops: [{ path, patch: { deployed: day } }, { path: spec, patch: { status: "done" } }] });
  expect(livePlan(view, ready, day, () => undefined)(view)).not.toHaveProperty("ops");
  expect(livePlan(view, ready, day, () => ({ ...current(), blocked: new Set(["x"]) }))(view)).not.toHaveProperty("ops");
});

test("a competing merge, manual mark, pause or new phase cancels inference at the publishing tip", async () => {
  for (const [file, change] of Object.entries({ merge: { ...phase, merges: [first] }, manual: { ...phase, deployed: "2026-12-08" },
    pause: { ...docs[spec] as object, status: "paused" }, added: { ...docs[spec] as object, phases: ["1", "2"] } })) {
    const record = fakeRecord();
    seedRecord(record, docs);
    const target = file === "merge" || file === "manual" ? path : spec;
    record.racerBeforeNextPush = () => record.landFromAnotherMachine([{ path: target, text: serializeDoc(change) }]);
    await writeRecord(record, livePlan(viewOf(docs), ready, day, current), { validate: validateRecordDoc });
    expect(docOf(record, target)).toEqual(change);
    expect(docOf(record, path)).not.toHaveProperty("deployed", day);
    expect(docOf(record, spec)).not.toHaveProperty("status", "done");
  }
});

test("finish replans already released work when a new phase arrives during the push", async () => {
  const done = joinedDocs("x", [{ ...phase, deployed: day }], { layout: 4, status: "active" });
  const record = fakeRecord();
  seedRecord(record, done);
  const next = joinedDocs("x", [{ ...phase, deployed: day }, phaseDoc({ id: "2" })], { layout: 4, status: "active" });
  record.racerBeforeNextPush = () => record.landFromAnotherMachine(Object.entries(next).map(([path, doc]) => ({ path, text: serializeDoc(doc) })));
  await publishLive(record, viewOf(done), new Map(), day, current, "x");
  expect(docOf(record, spec)).toMatchObject({ status: "active", phases: ["1", "2"] });
});

test.each([[true, 0], [false, 1]])("origin is asked once whether main is still the judged one, and what this computer hears meanwhile counts (main moves: %s)", async (moves, released) => {
  const record = fakeRecord();
  seedRecord(record, docs);
  let heard = "judged", asked = 0;
  const main = { tip: "judged", heard: () => heard, isPublished: () => { asked++; return true; } };
  let tries = 0;
  const race = () => {
    if (++tries < 4) record.racerBeforeNextPush = race;
    else if (moves) heard = "newer";
    record.landFromAnotherMachine([{ path: "cards/0/c9.json", text: `{"try":${tries}}` }]);
  };
  record.racerBeforeNextPush = race;
  const result = await publishLive(record, viewOf(docs), ready, day, current, undefined, main);
  expect({ asked, tries, why: result.why }).toEqual({ asked: 1, tries: 4, why: moves ? "published policy changed" : undefined });
  expect(Number("deployed" in (docOf(record, path) as object))).toBe(released);
});

test("a check gains a named consumer at publication without losing the release", () => {
  const check = phaseDoc({ id: "2", work: "check", code: false });
  const before = viewOf(joinedDocs("x", [phase, check], { layout: 4, status: "active" }));
  const publish = livePlan(before, ready, day, current);
  const after = (ref: string) => viewOf({ ...joinedDocs("x", [phase, check], { layout: 4, status: "active" }),
    ...joinedDocs("y", [phaseDoc({ needs: [ref] })], { layout: 4 }) });
  const result = publish(after("x#1-2"));
  expect("ops" in result && result.ops.filter(op => op.op === "update" && op.patch.status)).toEqual([]);
  expect("ops" in result && result.ops[0]).toMatchObject({ path, patch: { deployed: day } });
  expect(publish(after("x"))).toMatchObject({ ops: [{ path }, { path: spec, patch: { status: "done" } }] });
});

test("a published file consumer still needs the check on the board", () => {
  const check = phaseDoc({ id: "2", work: "check", code: false });
  const view = viewOf(joinedDocs("x", [{ ...phase, deployed: day }, check], { layout: 8, status: "active" }));
  const texts = specFiles([{ id: "1", edges: "needs: [x#2]", tasks: ["Read result"] }]);
  const files = [{ name: "y", path: "docs/specs/y", read: (path: string) => texts.get(path), has: (path: string) => texts.has(path) }];
  expect(livePlan(view, ready, day, () => ({ ...current(), files }))(view)).toEqual({ unchanged: true });
});

function freshBoard(project: string, record: FakeRecord, held = false) {
  const plans = planSourceOf({ kind: "read", view: viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! }), live: true });
  const nodes = loadNodes(project, plans);
  const states = new Map([...nodes].map(([name, node]) => [name, plans.state(node.spec)]));
  const claims = held ? [runtimeBoardClaim("remote", { spec: "checkout", phase: "2" })] : [];
  return buildRuntimeBoard(runtimeInputs(boardInputs([], { plans, nodes, states }), { claims }), NOW);
}

test("only automatic closure leaves the named ask executable, until a status edit", async () => {
  const fixture = createContextFixture();
  try {
    fixture.write("../_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
    const record = fakeRecord();
    const runner = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: STUB_ORIGIN }]]);
    const deps = contextDeps({ runner, seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
    const ask = phaseDoc({ id: "2", work: "ask", code: false });
    const check = phaseDoc({ id: "3", work: "check", code: false });
    const initial = {
      ...joinedDocs("checkout", [{ ...phase, deployed: day }, ask, check], { layout: 8, status: "active" }),
      "cards/0/c1.json": cardDoc({ id: "c1", coveredBy: ["checkout"] }),
      "sources/c1/a.json": sourceDoc({ card: "c1", app: "spec", ref: "spec:checkout" }),
      "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["checkout#2-3"], status: "done", closed: { at: day, by: "A", why: "sent" } }),
      "cards/0/c3.json": cardDoc({ id: "c3", tags: ["Work: setup"] }),
    };
    seedRecord(record, initial);
    const before = freshBoard(fixture.project, record);
    expect(before.lanes.needsYou).toContainEqual({ kind: "spec-complete", card: "c1", spec: "checkout", hasFollowUps: true });
    expect(boardOutput({ ok: true, value: before }, { local: true, json: false })).toContain("All required phases finished. Is the spec complete?");
    await publishLive(record, viewOf(initial), new Map(), day, current, "checkout");
    const show = (hint = "2") => contextPack(fixture.project, { mode: "execute", name: "checkout", hint }, deps);
    expect(docOf(record, specDocPath("checkout"))).toMatchObject({ status: "done" });
    const loaded = { ok: true, value: freshBoard(fixture.project, record) } as const;
    const args = parseBoardArgs(["noCode"]);
    if (typeof args === "string") throw Error(args);
    const text = boardOutput(loaded, args);
    expect(text).toContain("SETUP, CHECKS AND QUESTIONS");
    expect(text).toMatch(/ask +checkout · 2 +Phase 2/);
    expect(text).toMatch(/check +checkout · 3 +Phase 3/);
    const full = boardOutput(loaded, { ...args, lane: undefined });
    expect(full).toContain("Not ranked (1)");
    expect(full).toContain("verify the request and close with evidence");
    expect(full).not.toContain("Is the spec complete?");
    expect(text).not.toContain("Not ranked");
    const { lanes, cards } = JSON.parse(boardOutput(loaded, { ...args, json: true })).board;
    expect(cards.unranked).toEqual(["c3"]);
    expect(lanes.needsYou).toContainEqual(expect.objectContaining({ kind: "card-open", card: "c2", open: ["checkout#2 is open", "checkout#3 is open"] }));
    expect(lanes.ready).toBeEmpty();
    expect(lanes.noCode).toMatchObject([{ work: "ask", phase: "2" }, { work: "check", phase: "3" }]);
    expect(freshBoard(fixture.project, record, true).lanes.noCode.map(r => r.phase)).toEqual(["3"]);
    const pack = await show();
    expect(pack).toContain("Phase 2 · ask");
    expect(pack).not.toContain("Inspection only");
    expect(pack).not.toContain("Stop execution: spec is done");
    const tick = tickPlan({ spec: "checkout", phase: "2", task: "2.1", evidence: "Reply received on Dec 12", at: NOW.toISOString(), tree: "here" });
    await writeRecord(record, tick, { validate: validateRecordDoc });
    expect(docOf(record, specDocPath("checkout"))).toMatchObject({ status: "done" });
    const after = freshBoard(fixture.project, record).lanes;
    expect(after.noCode.map(r => r.phase)).toEqual(["3"]);
    expect(after.needsYou).toContainEqual(expect.objectContaining({ kind: "card-open", card: "c2", open: ["checkout#3 is open"] }));
    for (const value of ["active", "done"]) {
      await writeRecord(record, fieldPlan({ spec: "checkout", key: "status", value }), { validate: validateRecordDoc });
    }
    expect(freshBoard(fixture.project, record).lanes.noCode).toBeEmpty();
    expect(await show("3")).toContain("Stop execution: spec is done");
  } finally { fixture.cleanup(); }
});
