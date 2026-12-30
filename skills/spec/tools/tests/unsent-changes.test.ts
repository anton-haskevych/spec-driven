import { sendUntilNothingIsLeft } from "../sync/sender";
import { expect, test } from "bun:test";
import { eventsAfter } from "../hub/events";
import type { Hub } from "../hub/open";
import { serializeDoc } from "../record/document";
import type { RecordPlan } from "../record/write";
import { unsentChanges } from "../record/unsent";
import { sendGroup, type SendPorts } from "../sync/send";
import { storeWrite } from "../record/confirm-write";
import { stepTo, storeStep, type RecordStep } from "../record/confirmed";
import { saveChange } from "../record/save-change";
import { commitLog, docOf, fakeRecord, historyOf, seedRecord, type FakeRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";

const PROJECT = "crm", LIST = "specs/tags/list.json", OTHER = "specs/search/list.json", NOTES = "specs/tags/notes.json";

// Adds a line. Done twice, it is there twice.
const planners = {
  line: (args: unknown): RecordPlan => (view) => {
    const { to, text, needs, last } = args as { to: string; text: string; needs?: string; last?: string };
    const { lines } = view.doc(to) as { lines: string[] };
    if (needs && !(view.doc(LIST) as { lines: string[] }).lines.includes(needs)) return { refused: `there is no ${needs}` };
    if (last !== undefined && lines.at(-1) !== last) return { refused: `the last one is no longer ${last}`, final: true };
    if (lines.includes("closed")) return { refused: "Taras closed it at 10:20" };
    return { ops: [{ op: "update", path: to, patch: { lines: [...lines, text] } }], message: `record: line ${text}` };
  },
};

function computer(record: FakeRecord, home: ReturnType<typeof hubFolder>) {
  const hub = home.open();
  const read = () => {
    const tip = record.fetchTip();
    if (tip.kind !== "at") return "origin unreachable";
    firstLook(hub, record, tip.sha);
    storeWrite(hub, PROJECT, historyOf(record), tip.sha, 1);
    return undefined;
  };
  const ports: SendPorts = { hub, project: PROJECT, record, history: () => historyOf(record), planners, validate: () => [], now: () => 1, bringOlder: async () => new Map(), bring: () => ({ kind: "pushed" }), refresh: async () => read() };
  read();
  return {
    hub, ports, read,
    save: (text: string, more: { to?: string; needs?: string; last?: string } = {}, commonDir = "/crm/.git") => {
      const args = { to: LIST, text, spec: more.to === OTHER ? "search" : "tags", ...more };
      return saveChange({ hub, project: PROJECT, commonDir, planners, validate: () => [] }, { command: "line", args }, planners.line(args));
    },
    send: () => sendGroup(ports),
    waiting: () => valueOf(unsentChanges(hub, PROJECT)).map(({ args }) => (args as { text: string }).text),
    told: () => valueOf(eventsAfter(hub, { hub: hub.id, seq: 0 })).events.map(({ kind, text }) => `${kind}: ${text}`),
  };
}

function firstLook(hub: Hub, record: FakeRecord, tip: string) {
  if (hub.db.query("SELECT 1 FROM synced WHERE record_tip IS NOT NULL").get() === null) valueOf(storeStep(hub, PROJECT, valueOf(stepTo(historyOf(record), PROJECT, undefined, tip, true, new Set(valueOf(unsentChanges(hub, PROJECT)).map(({ marker }) => marker)))) as RecordStep));
}

const board = () => {
  const record = fakeRecord();
  seedRecord(record, { "meta.json": { layout: 4 }, [LIST]: { lines: [] }, [OTHER]: { lines: [] }, [NOTES]: { lines: [] } });
  return record;
};
const linesOf = (record: FakeRecord, path = LIST) => (docOf(record, path) as { lines: string[] }).lines;

test("two saved changes leave in one push as two commits", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  expect([mac.save("one").kind, mac.save("two").kind]).toEqual(["saved", "saved"]);
  expect(linesOf(record)).toEqual([]);
  await mac.send();
  expect(linesOf(record)).toEqual(["one", "two"]);
  expect(commitLog(record).slice(0, 2).map((message) => message.split("\n")[0])).toEqual(["record: line two", "record: line one"]);
  expect(mac.waiting()).toEqual([]);
  expect(mac.told().filter((line) => line.startsWith("board-changed")), "told once, when it landed").toEqual(["board-changed: line one", "board-changed: line two"]);
});

for (const reload of [false, true]) test(`a push whose answer was lost is found and not repeated${reload ? ", also when the hub reads everything again" : ""}`, async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("one");
  mac.save("two");
  record.nextPush = "lost";
  expect((await mac.send()).kind).toBe("problem");
  expect(mac.waiting()).toEqual(["one", "two"]);
  if (reload) home.raw((db) => db.run("UPDATE synced SET record_tip = NULL"));
  mac.read();
  expect(mac.waiting()).toEqual([]);
  await mac.send();
  expect(linesOf(record)).toEqual(["one", "two"]);
});

test("a push that arrives after its retry changes nothing", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("one");
  record.nextPush = "late";
  await mac.send();
  await mac.send();
  record.arrive();
  mac.read();
  expect(linesOf(record)).toEqual(["one"]);
});

test("whoever loses the race plans again on the newer board, and a change that no longer fits is given back with its reason", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("one");
  mac.save("elsewhere", { to: OTHER });
  record.racerBeforeNextPush = () => void record.landFromAnotherMachine([{ path: LIST, text: serializeDoc({ lines: ["theirs", "closed"] }) }]);
  await mac.send();
  expect(linesOf(record)).toEqual(["theirs", "closed"]);
  expect(linesOf(record, OTHER)).toEqual(["elsewhere"]);
  expect(mac.waiting()).toEqual([]);
  expect(mac.told().filter((line) => line.startsWith("change-dropped"))).toEqual([expect.stringContaining("Taras closed it at 10:20")]);
});

test("a change that waits holds only later ones that need it or touch what it touches", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("commit elsewhere");
  mac.save("after it");
  mac.save("needs it", { needs: "commit elsewhere", to: NOTES });
  mac.save("other spec", { to: OTHER });
  mac.ports.bring = ({ args }) => (args as { text: string }).text === "commit elsewhere" ? { kind: "waits", reason: "a release is under way" } : { kind: "pushed" };
  await mac.send();
  expect(linesOf(record, OTHER)).toEqual(["other spec"]);
  expect(linesOf(record)).toEqual([]);
  expect(mac.waiting()).toEqual(["commit elsewhere", "after it", "needs it"]);
  mac.ports.bring = () => ({ kind: "pushed" });
  await mac.send();
  expect(linesOf(record)).toEqual(["commit elsewhere", "after it"]);
  expect(linesOf(record, NOTES)).toEqual(["needs it"]);
});

test("what an older version left in one clone holds nothing of another clone, except what needs it", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("from here");
  mac.save("from the other clone", {}, "/second/.git");
  mac.save("needs it", { needs: "from here", to: NOTES }, "/second/.git");
  mac.ports.bringOlder = async () => new Map([["/crm/.git", "5.json can't be read"]]);
  expect((await mac.send()).kind).toBe("sent");
  expect([linesOf(record), mac.waiting()]).toEqual([["from the other clone"], ["from here", "needs it"]]);
  // Nothing the remote could do about it.
  expect(await mac.send()).toEqual({ kind: "blocked", reason: expect.stringContaining("5.json can't be read") });
  mac.ports.bringOlder = async () => new Map();
  await mac.send();
  expect([linesOf(record), linesOf(record, NOTES), mac.waiting()]).toEqual([["from the other clone", "from here"], ["needs it"], []]);
});

test("a commit that left its branch gives its change back, and a rule of the server is no lost race", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("rebased away");
  mac.ports.bring = () => ({ kind: "gone", reason: "abc1234 is no longer on feat/tags" });
  await mac.send();
  expect(mac.waiting()).toEqual([]);
  expect(mac.told().at(-1)).toContain("abc1234 is no longer on feat/tags");
  mac.ports.bring = () => ({ kind: "pushed" });
  mac.save("fine");
  record.nextPush = "turned down";
  const looks = record.fetches;
  expect(await mac.send()).toEqual({ kind: "problem", reason: expect.stringContaining("protected ref") });
  expect(record.fetches).toBe(looks + 1);
  expect(mac.waiting()).toEqual(["fine"]);
});

test("a sender that loses the turn during refresh brings no commit and writes nothing", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home), before = record.tip;
  let owns = true;
  mac.save("mine");
  mac.ports.refresh = async () => { owns = false; return mac.read(); };
  mac.ports.bring = () => { throw Error("sent after takeover"); };
  await sendGroup(mac.ports, () => owns);
  expect(record.tip).toBe(before);
  expect(mac.waiting()).toEqual(["mine"]);
});

test("a change that can't hold is refused when it is saved, against what others here saved before", () => {
  using home = hubFolder();
  const mac = computer(board(), home);
  expect(mac.save("two", { needs: "one" })).toEqual({ kind: "refused", reason: "there is no one" });
  mac.save("one");
  expect(mac.save("two", { needs: "one" }).kind).toBe("saved");
  expect(mac.waiting()).toEqual(["one", "two"]);
});

test("a change that can never fit leaves at once, unless what it goes on from was not even planned yet", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  mac.save("one");
  mac.save("after one", { last: "one" }, "/second/.git");
  mac.ports.bringOlder = async () => new Map([["/crm/.git", "5.json can't be read"]]);
  await mac.send();
  expect(mac.waiting()).toEqual(["one", "after one"]);
  mac.ports.bringOlder = async () => new Map();
  await mac.send();
  expect(linesOf(record)).toEqual(["one", "after one"]);

  mac.save("commit elsewhere", { to: NOTES });
  mac.save("too late", { last: "after one" });
  record.landFromAnotherMachine([{ path: LIST, text: serializeDoc({ lines: ["theirs"] }) }]);
  mac.ports.bring = ({ args }) => (args as { text: string }).text === "commit elsewhere" ? { kind: "waits", reason: "a release is under way" } : { kind: "pushed" };
  await mac.send();
  expect([mac.waiting(), linesOf(record)]).toEqual([["commit elsewhere"], ["theirs"]]);
});

test("a denied batch stays queued across wakes while unrelated work can leave", async () => {
  using home = hubFolder();
  const record = board(), mac = computer(record, home);
  const saved = mac.save("mine"), before = record.tip;
  if (saved.kind !== "saved" || !saved.send) throw Error("no turn");
  const pushes: string[] = [], pauses: number[] = [];
  const push = record.push;
  record.push = (sha, lease) => {
    pushes.push(sha);
    return push(sha, lease);
  };
  record.nextPush = "turned down";
  await sendUntilNothingIsLeft({ hub: mac.hub, project: PROJECT, pid: process.pid, now: Date.now,
    sendClaims: () => undefined, send: owns => sendGroup(mac.ports, owns), sendWork: async () => ({ kind: "nothing" }),
    settleClaims: () => undefined, giveBack: async () => ({ kind: "nothing" }), pause: async ms => { pauses.push(ms); },
  }, saved.send);
  expect([record.tip, pushes.length, pauses]).toEqual([before, 1, []]);
  const restarted = computer(record, home);
  restarted.save("independent", { to: OTHER });
  await restarted.send();
  expect([linesOf(record), linesOf(record, OTHER), pushes.length]).toEqual([[], ["independent"], 2]);
  expect(valueOf(unsentChanges(mac.hub, PROJECT))).toMatchObject([{ problem: expect.stringContaining("protected ref"), held: false }]);
  await restarted.send();
  expect(linesOf(record)).toEqual(["mine"]);
});
