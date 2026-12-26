import { afterEach, beforeEach, expect, test } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { phaseContext } from "../commands/phase/context";
import { recordCommand } from "../commands/record";
import { inHub } from "../hub/open";
import { change } from "../hub/change";
import { valueOf } from "./hub-fixture";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import type { RecordHistory } from "../record/confirmed";
import { basedOn } from "../plan/ops/note-baseline";
import { serializeDoc } from "../record/document";
import type { UnsentChange } from "../record/unsent";
import { noteStands } from "../sync/note-stands";
import { joinedCheckout, phaseDeps, recordDeps, type FakeCheckout } from "./command-deps";
import { commitLog, docOf, fakeChanges } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

// A note edit can be sent long after it was made. By then somebody else may have left a note there.

const path = phaseDocPath("alpha", "1");
const SECOND = Date.parse("2026-12-11T12:05:00Z");
let tree: Tree, checkout: FakeCheckout;
beforeEach(async () => {
  tree = createTree("late-notes-");
  checkout = joinedCheckout(tree, [phaseDoc({ handoff: { at: "2026-12-11T09:00:00Z", by: "predecessor", note: "What the predecessor left" } })]);
  // Without a network a command goes by what was read before.
  checkout.record.fetchTip();
  await send();
});
afterEach(() => tree.cleanup());

const phase = () => docOf(checkout.record, path) as PhaseDoc;
const note = (text: string | undefined, { by = "me", ms = 0 } = {}) => phaseCommand(tree.root, ["note", "alpha", "1", ...(text === undefined ? ["--clear"] : ["--file", tree.write(`${by}.md`, text)])],
  phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: by }, now: () => new Date(SECOND + ms) }));
const elsewhere = (change: Partial<PhaseDoc>) => { const { handoff: _old, ...rest } = phase(); checkout.record.landFromAnotherMachine([{ path, text: serializeDoc({ ...rest, ...change }) }]); };
const theirs = (text: string, by = "successor") => ({ at: "2026-12-11T12:05:00Z", by, note: text });
const send = () => fakeChanges(checkout.record).letLeave(() => true);
const waiting = () => { const left = fakeChanges(checkout.record).waiting(); return left.ok ? left.value.length : left.reason; };

for (const [what, text] of [["another text", "Go on with the parser"], ["the same text", "What the predecessor left"]] as const)
  test(`a clear that loses the race to a replacement in the same second leaves it, with ${what}`, async () => {
    checkout.record.racerBeforeNextPush = () => elsewhere({ handoff: theirs(text) });
    await note(undefined, { ms: 100 });
    expect([phase().handoff, waiting()]).toEqual([theirs(text), 0]);
  });

test("a task that somebody ticked meanwhile is no reason to keep the note", async () => {
  checkout.record.racerBeforeNextPush = () => elsewhere({ handoff: phase().handoff!, tasks: [task({ id: "1.1", done: true })] });
  await note(undefined, { ms: 100 });
  expect([phase().handoff, phase().tasks[0]?.done]).toEqual([undefined, true]);
});

test("a draft for an empty phase doesn't come back after a successor wrote there and cleared it", async () => {
  await note(undefined);
  checkout.record.offline = true;
  await note("My draft");
  expect(waiting()).toBe(1);
  checkout.record.offline = false;
  elsewhere({ handoff: theirs("Done with it") });
  elsewhere({});
  await send();
  expect([phase().handoff, waiting()]).toEqual([undefined, 0]);
});

for (const before of [true, false]) test(`a predecessor rejected ${before ? "before" : "after"} a draft was saved cannot mask a remote clear`, async () => {
  if (before) await note(undefined);
  checkout.record.offline = true;
  await note(before ? "Broken draft" : undefined);
  const queue = fakeChanges(checkout.record);
  const first = valueOf(queue.waiting())[0]!;
  const corrupt = () => valueOf(inHub((hub) => change(hub, (db) => {
    db.run("UPDATE unsent SET actor = 'null' WHERE id = ?", [first.id]);
    return { ok: true, value: undefined, events: "bookkeeping" };
  })));
  if (before) corrupt();
  await note("Keep this draft");
  if (!before) corrupt();
  const draft = valueOf(queue.waiting())[1]!;
  if (before) expect(draft.args).not.toHaveProperty("basedOn.after");
  checkout.record.offline = false;
  elsewhere({ handoff: theirs("Successor") });
  elsewhere({});
  await send();
  expect(phase().handoff).toBeUndefined();
  expect(valueOf(queue.displaced()).map(({ args }) => JSON.parse(args))).toEqual([first.args, draft.args]);
});

test("edits made one after the other without a network arrive in order, also when the first one's answer got lost", async () => {
  checkout.record.offline = true;
  await note("One");
  await note("Two", { by: "helper" });
  await note(undefined);
  expect(waiting()).toBe(3);
  checkout.record.offline = false;
  await send();
  expect([phase().handoff, waiting()]).toEqual([undefined, 0]);

  checkout.record.nextPush = "lost";
  await note("Three");
  await note("Four");
  await send();
  expect(phase().handoff).toMatchObject({ by: "me", note: "Four" });
  expect(commitLog(checkout.record).filter((message) => message.startsWith("record: note"))).toHaveLength(5);
});

test("a chain of edits stops at the first note of somebody else", async () => {
  checkout.record.offline = true;
  await note("One");
  await note("Two");
  expect(waiting()).toBe(2);
  checkout.record.offline = false;
  elsewhere({ handoff: theirs("Mine now") });
  await send();
  expect([phase().handoff, waiting()]).toEqual([theirs("Mine now"), 0]);
});

test("whoever read a note may clear it, whatever the clock of its author said", async () => {
  elsewhere({ handoff: { ...theirs("From a computer whose clock runs ahead"), at: "2026-12-11T12:10:00Z" } });
  await note(undefined);
  expect(phase().handoff).toBeUndefined();
});

test("a history that can't be read right now keeps the edit waiting, and a replaced board gives it back", () => {
  const change = { id: 2, command: "note", args: { spec: "alpha", phase: "1", at: "T1", by: "me", basedOn: { note: "none", tip: "t1" } }, commonDir: "/c", marker: "m2", madeAt: 1, held: false };
  const stands = (versions: ReturnType<RecordHistory["versions"]>) => noteStands(change, { tip: "t2", unsent: [change], history: () => ({ versions: () => versions }) })?.kind;
  expect([stands({ ok: false, reason: "disk I/O error" }), stands({ ok: true, value: "replaced" }), stands({ ok: true, value: [{}] })]).toEqual(["offline", "gone", undefined]);
});

test("an edit of another session here that was saved in between counts like one that landed", () => {
  const args = { spec: "alpha", phase: "1", at: "T1", by: "me" }, row = { command: "note", commonDir: "/c", madeAt: 1, held: false };
  const own = { ...row, id: 1, marker: "own", args }, other = { ...row, id: 2, marker: "other", args };
  const mine = { ...row, id: 3, marker: "mine", args: { ...args, basedOn: { note: "none", tip: "t1", after: "own" } } };
  const stands = (unsent: UnsentChange[]) => noteStands(mine, { tip: "t1", unsent, history: () => { throw Error("the board didn't move"); } })?.kind;
  expect([stands([own, mine]), stands([own, other, mine])]).toEqual([undefined, "gone"]);
});

const LONG = `Start with the parser. ${"All of this matters. ".repeat(20)}The end.`;
const status = (by: string) => recordCommand(tree.root, ["status"], recordDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: by }, now: () => new Date(SECOND) }));
const kept = async () => { const open = fakeChanges(checkout.record).displaced(); return open.ok ? open.value.length : open.reason; };
async function displace(text: string | undefined, left = theirs("Mine now")) {
  checkout.record.fetchTip();
  checkout.record.offline = true;
  await note(text);
  checkout.record.offline = false;
  elsewhere({ handoff: left });
  await send();
}

for (const at of ["2026-12-11T12:05:00Z", "2026-12-11T12:06:00Z"]) test(`a draft that lost to a note of ${at} is kept whole for whoever comes next, until somebody who read it wrote the next one`, async () => {
  await displace(LONG, { ...theirs("Mine now"), at });
  expect([phase().handoff?.note, waiting(), await kept()]).toEqual(["Mine now", 0, 1]);
  // A routine note by somebody who never read it.
  expect(await note("Routine", { by: "unaware", ms: 90_000 })).toContain("record status");
  expect([phase().handoff?.note, await kept()]).toEqual(["Routine", 1]);

  for (const reader of ["successor", "successor", "another"]) expect(await status(reader)).toContain(LONG);
  expect(await status("successor")).not.toContain("everything is sent");
  await note("Both together", { by: "successor", ms: 120_000 });
  expect([phase().handoff?.note, await kept()]).toEqual(["Both together", 0]);
});

test("a correction that is displaced itself settles nothing", async () => {
  await displace("First draft");
  await status("me");
  await displace("Second draft", theirs("Mine again"));
  expect(await kept()).toBe(2);
});

test("a clear that lost is told, and a session that heard of it can leave the phase empty", async () => {
  await displace(undefined);
  elsewhere({});
  await note(undefined, { by: "successor" });
  expect(await kept()).toBe(1);
  await status("successor");
  await note(undefined, { by: "successor" });
  expect(await kept()).toBe(0);
});

test("a second clear without a network queues nothing and says that the first one still waits", async () => {
  checkout.record.offline = true;
  await note(undefined);
  expect(await note(undefined)).toContain("not sent yet");
  expect(waiting()).toBe(1);
});

test("words that were made ready for an earlier note are not written over the one that is there now", async () => {
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: "cloud-1a2b3c4d" }, now: () => new Date(SECOND) }), context = phaseContext(tree.root, deps);
  const ready = basedOn(phase().handoff, { spec: "alpha", phase: "1" }, { tip: { kind: "at", sha: checkout.record.tip! } }, []);
  elsewhere({ handoff: theirs("Mine now") });
  const writer = context.writerFor("alpha");
  if (typeof writer === "string" || !ready) throw Error("no writer");
  expect((await writer.note({ phase: "1", note: "Last words", at: "2026-12-11T12:05:00Z", basedOn: ready })).kind).toBe("invalid");
  expect(phase().handoff?.note).toBe("Mine now");
});
