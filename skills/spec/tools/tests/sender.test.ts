import { expect, test } from "bun:test";
import { change } from "../hub/change";
import type { Hub } from "../hub/open";
import { keepsSending, takeSending, takeSendingWhenLeft } from "../record/sending-turn";
import type { Sent } from "../sync/send";
import { waitForTurn } from "../sync/wait-for-turn";
import { processHolder } from "../core/pid-file";
import { endLater } from "../sessions/closings";
import { giveBack } from "../hub/lease";
import { sendUntilNothingIsLeft } from "../sync/sender";
import { event, hubFolder, valueOf } from "./hub-fixture";

const PROJECT = "p", GONE = 2 ** 22 + 1;
const save = (hub: Hub, marker: string, now = 0) => valueOf(change(hub, (db) => {
  const turn = takeSending(db, PROJECT, now);
  return { ok: true, value: turn, events: [event("saved")], unsent: [{ project: PROJECT, commonDir: "/p/.git", kind: "note", args: {}, actor: "{}", marker }] };
}));
const sendAll = (hub: Hub): Sent => {
  const { changes } = valueOf(change(hub, (db) => ({ ok: true, value: db.run("DELETE FROM unsent"), events: "bookkeeping" })));
  return changes ? { kind: "sent", count: changes } : { kind: "nothing" };
};

// Plays the process on a clock of its own and writes down when it sent.
function sender(hub: Hub, answer: (at: number) => Sent, during: (at: number) => void = () => {}) {
  let now = 0;
  const sentAt: number[] = [];
  return { sentAt, run: (turn: NonNullable<ReturnType<typeof save>>) => sendUntilNothingIsLeft({
    hub, project: PROJECT, pid: process.pid, now: () => now,
    sendClaims: () => undefined,
    async send() { sentAt.push(now); return answer(now); },
    sendWork: async () => ({ kind: "nothing" }),
    giveBack: async () => ({ kind: "nothing" }),
    settleClaims: () => undefined,
    async pause(ms) { now += ms; during(now); },
  }, turn) };
}

test("the first change leaves at once, those saved meanwhile leave together ten seconds later, and then it ends", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { sentAt, run } = sender(hub, () => sendAll(hub), (now) => {
    if (now === 10_000) for (const marker of ["b", "c"]) expect(save(hub, marker, now), "somebody sends already").toBeUndefined();
  });
  await run(save(hub, "a")!);
  expect(sentAt).toEqual([0, 10_000]);
  expect(save(hub, "d"), "nobody sends any more").toBeDefined();
});

test("without a remote it tries once a minute, and gives up after thirty tries with the change still there", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { sentAt, run } = sender(hub, () => ({ kind: "problem", reason: "origin unreachable" }));
  await run(save(hub, "a")!);
  expect([sentAt.length, sentAt[1]]).toEqual([30, 60_000]);
  expect(valueOf(change(hub, (db) => ({ ok: true, value: db.query("SELECT marker FROM unsent").all(), events: "bookkeeping" })))).toEqual([{ marker: "a" }]);
});

test("while only something on this computer is in the way, what others save still leaves after ten seconds", async () => {
  using home = hubFolder();
  const hub = home.open();
  const { sentAt, run } = sender(hub, (at) => at < 20_000 ? { kind: "blocked", reason: "a file can't be read" } : sendAll(hub));
  await run(save(hub, "a")!);
  expect(sentAt).toEqual([0, 10_000, 20_000]);
});

test("the last blocked attempt ends without another delay", async () => {
  using home = hubFolder();
  const hub = home.open(), pauses: number[] = [];
  const job = sender(hub, () => ({ kind: "blocked", reason: "folder busy" }), at => pauses.push(at));
  await job.run(save(hub, "a")!);
  expect(pauses).toEqual(job.sentAt.slice(1));
});

test("a sender that was killed holds nobody up, and one that lost its turn sends nothing", async () => {
  using home = hubFolder();
  const hub = home.open();
  const first = save(hub, "a")!;
  expect(keepsSending(hub, first, GONE, 0)).toBe(true);
  const next = takeSendingWhenLeft(hub, PROJECT, 1);
  expect(next).toBeDefined();
  const { sentAt, run } = sender(hub, () => sendAll(hub));
  await run(first);
  expect(sentAt).toEqual([]);
  await run(next!);
  expect(takeSendingWhenLeft(hub, PROJECT, 2), "nothing is left").toBeUndefined();
});

test("behind a sender of an older version, which leaves what closed sessions give back, one process waits for its turn", async () => {
  using home = hubFolder();
  const hub = home.open(), older = save(hub, "a")!;
  let now = 0;
  const waits = (during: () => void) => waitForTurn({ hub, project: PROJECT, holder: processHolder(process.pid), now: () => now, async pause(ms) { now += ms; during(); } });
  valueOf(endLater(hub, { project: PROJECT, session: "s", commonDir: "/p/.git", person: "anton", host: "mac" }, 0));
  let second: unknown = "not asked";
  const turn = await waits(() => {
    if (now === 2_000) void waits(() => { throw Error("two of them wait"); }).then((answer) => { second = answer; });
    if (now === 6_000) valueOf(change(hub, (db) => (db.run("DELETE FROM unsent"), giveBack(db, older), { ok: true, value: undefined, events: "bookkeeping" })));
  });
  expect([turn !== undefined, now, second]).toEqual([true, 6_000, undefined]);
});
