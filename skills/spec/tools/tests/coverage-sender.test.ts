import { cardDoc, sourceDoc } from "./record-factories";
import { cardIntentPlan, type CardIntent } from "../cards/intents";
import { changesAt } from "../record/changes-here";
import { coverCard } from "../commands/card/edit";
import { coverageDelivery } from "../cards/delivery";
import { createTree } from "./tree";
import { docOf, fakeRecordReadPort, historyOf, seedRecord } from "./fake-record";
import { endCard } from "../commands/card/close";
import { expect, test } from "bun:test";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { listCards } from "../commands/card/list";
import { planning } from "../plan/intents";
import { sendGroup, type SendPorts } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { specDocPath } from "../plan/kinds";
import { specStatusCommand } from "../commands/spec-status";
import { stepTo, storedTip, storeStep } from "../record/confirmed";

const close = { action: "close", id: "c1", status: "done", by: "Anton", at: "2026-12-26", why: "delivered" } as const;

function computer(coveredBy = ["alpha"]) {
  const home = hubFolder(), hub = home.open(), project = "crm", tree = createTree();
  const checkout = joinedCheckout(tree), { record } = checkout;
  seedRecord(record, {
    "cards/0/c1.json": cardDoc({ id: "c1", commitment: "promised", coveredBy }),
    "sources/c1/a.json": sourceDoc({ card: "c1" }),
  });
  const starts: string[] = [];
  const changes = changesAt({ project, commonDir: tree.root, on: work => work(hub), isThere: () => false,
    pause: async () => {}, start: start => { starts.push(start.project); } });
  const waiting = () => valueOf(changes.waiting());
  const refresh = () => {
    const step = valueOf(stepTo(historyOf(record), project, valueOf(storedTip(hub, project)), record.tip!, true, new Set(waiting().map(({ marker }) => marker))));
    if (typeof step !== "string") valueOf(storeStep(hub, project, step));
  };
  refresh();
  const ports: SendPorts = { ...sendPlanning, hub, project, record, history: () => historyOf(record), now: Date.now,
    refresh: async () => record.offline ? "offline" : void refresh(), bringOlder: async () => new Map(), bring: () => ({ kind: "pushed" }) };
  const read = { ...fakeRecordReadPort(record), unsent: waiting };
  const deps = phaseDeps({ runner: checkout.runner, env: {}, seams: { recordPorts: () => ({ port: record, read, changes }) } });
  const save = (args: CardIntent) => changes.save({ command: "card", args }, cardIntentPlan(args), planning);
  return { home, hub, tree, deps, record, waiting, starts, ports, save, refresh, send: () => sendGroup(ports),
    [Symbol.dispose]() { tree.cleanup(); home[Symbol.dispose](); } };
}

test("a queued close allocates only at delivery, including after losing the next number", async () => {
  using mac = computer();
  const { record, save, send } = mac;
  record.offline = true;
  const saved = save(close);
  if (saved.kind !== "saved") throw Error("expected a local edit");
  expect(saved.view.doc("cards/0/c1.json")).toMatchObject({ status: "done" });
  expect(saved.view.doc("cards/0/c2.json")).toBeUndefined();
  expect((await send()).kind).toBe("problem");
  record.offline = false;
  const other = cardDoc({ id: "c2", title: "Other" });
  record.racerBeforeNextPush = () => seedRecord(record, { "cards/0/c2.json": other });
  expect(await send()).toEqual({ kind: "sent", count: 1 });
  expect(docOf(record, "cards/0/c1.json")).toMatchObject({ status: "done", commitment: "promised", closed: { why: "delivered" } });
  expect(docOf(record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["alpha"], commitment: "asked" });
  expect(docOf(record, "sources/c3/a.json")).toMatchObject({ ref: "spec:alpha" });
  expect(record.filesAt(record.commits.get(record.tip!)!.parent).has("cards/0/c3.json")).toBeFalse();
  expect(save({ action: "update", id: "c3", fields: { title: "Confirmed" } }).kind).toBe("saved");
  await send();
  expect(docOf(record, "cards/0/c3.json")).toMatchObject({ title: "Confirmed" });
  expect(docOf(record, "cards/0/c2.json")).toEqual(other);
});

test("a competing phase link already covers a dropped card", async () => {
  using mac = computer();
  mac.save({ ...close, status: "dropped" });
  mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha#2"] }) });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "dropped" });
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});

test("missing prep facts hold the unlink and its sources while another card goes ahead", async () => {
  using mac = computer(["draft", "alpha#2", "alpha#3"]);
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2" }) });
  mac.refresh();
  mac.save({ action: "cover", id: "c1", add: [], remove: ["draft", "alpha#2"] });
  mac.save({ action: "source", source: sourceDoc({ card: "c1", role: "mention", quote: "Later" }) });
  mac.save({ action: "update", id: "c2", fields: { title: "Independent" } });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ title: "Independent" });
  expect(docOf(mac.record, "sources/c1/b.json")).toBeUndefined();
  expect(mac.waiting()).toHaveLength(2);
  expect(mac.waiting()[0]?.held).toBeFalse();
  mac.ports.complete = coverageDelivery(() => ({ claude: "---\nstatus: draft\n---\n# Early", brief: "> Start early" }));
  expect(await mac.send()).toEqual({ kind: "sent", count: 2 });
  expect(docOf(mac.record, "sources/c1/b.json")).toMatchObject({ quote: "Later" });
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ coveredBy: ["alpha#3"] });
  expect(docOf(mac.record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["draft"], title: "Early" });
  expect(docOf(mac.record, "sources/c3/a.json")).toMatchObject({ quote: "Start early" });
  expect(docOf(mac.record, "cards/0/c4.json")).toBeUndefined();
  expect(mac.save({ action: "cover", id: "c1", add: [], remove: ["draft"] }).kind).toBe("unchanged");
});

test.each([24, 25])("close replaces %i distinct specs in the original commit", async count => {
  const names = Array.from({ length: count }, (_, i) => "spec-" + i);
  using mac = computer([...names, "spec-0#1-3", "ended", "gone"]);
  mac.ports.complete = coverageDelivery(name => name === "gone" ? "deleted" : { claude: name === "ended" ? "---\nstatus: done\n---" : "# Work" });
  const before = mac.record.tip;
  mac.save(close);
  expect((await mac.send()).kind).toBe("sent");
  expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(before);
  expect(names.map((_, i) => docOf(mac.record, `cards/0/c${i + 2}.json`))).toMatchObject(names.map(name => ({ coveredBy: [name] })));
  expect(docOf(mac.record, `cards/0/c${count + 2}.json`)).toBeUndefined();
});

test("a rejected origin keeps the entire close queued until main alone fixes it", async () => {
  using mac = computer(["alpha", "prep"]);
  const before = mac.record.tip;
  mac.save(close);
  mac.ports.complete = coverageDelivery(name => name === "prep" ? { claude: "---\ncreated: bad\n---" } : undefined);
  await mac.send();
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()[0]).toMatchObject({ held: false, problem: expect.stringContaining("prep") });
  mac.ports.complete = coverageDelivery(() => ({ claude: "# Prep" }));
  expect((await mac.send()).kind).toBe("sent");
  expect(mac.waiting()).toBeEmpty();
});

test("the first coverage edit hands over an older sender with a queued close", async () => {
  using mac = computer();
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha"] }) });
  mac.refresh();
  expect(mac.save(close).kind).toBe("saved");
  const writer = () => mac.hub.db.query("SELECT value FROM meta WHERE key='min_writer'").get();
  expect(writer()).toEqual({ value: "2" });
  const line = await coverCard(mac.tree.root, ["c2", "--remove", "alpha"], mac.deps, "");
  expect(line).toContain("Replacement pending confirmation.");
  expect(writer()).toEqual({ value: "7" });
  expect(mac.starts).toEqual(["crm"]);
  expect((await mac.send()).kind).toBe("sent");
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "done" });
  expect(docOf(mac.record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["alpha"] });
});

test("close saved locally quotes no replacement number", async () => {
  using mac = computer();
  const answer = await endCard(mac.tree.root, "done", ["c1", "delivered"], mac.deps, "");
  expect(answer).toContain("Close saved here. Replacement pending confirmation.");
  expect(answer).not.toContain("c2");
  expect(mac.waiting()).toHaveLength(1);
});

test.each(["none", "covered", "conflict"])("a delayed joined reopen rechecks status and coverage on a race: %s", async rival => {
  using mac = computer([]);
  const path = specDocPath("alpha");
  const spec = docOf(mac.record, path) as object;
  const before = seedRecord(mac.record, { [path]: { ...spec, status: "done" } });
  mac.refresh();
  const result = await specStatusCommand(mac.tree.root, ["alpha", "active"], mac.deps.runner, mac.deps);
  expect(result).toContain("saved here");
  expect(mac.record.tip).toBe(before);
  if (rival === "covered") mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: ["alpha#2"] }) });
  if (rival === "conflict") mac.record.racerBeforeNextPush = () => seedRecord(mac.record, { [path]: { ...spec, status: "abandoned" } });
  await mac.send();
  expect(docOf(mac.record, path)).toMatchObject({ status: rival === "conflict" ? "abandoned" : "active" });
  if (rival === "none") {
    expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(before);
    expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
  } else if (rival === "covered") expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha#2"] });
  else expect(docOf(mac.record, "cards/0/c2.json")).toBeUndefined();
  expect(docOf(mac.record, "cards/0/c3.json")).toBeUndefined();
});

test.each([false, true])("list announces the confirmed replacement once after a lost answer and later edit (reload %s)", async reload => {
  using mac = computer();
  const list = (...args: string[]) => listCards(mac.tree.root, args, mac.deps, "");
  mac.save(close);
  mac.record.nextPush = "lost";
  expect((await mac.send()).kind).toBe("problem");
  const notice = "c1 closed. Work on alpha continues on c2.";
  expect(list()).not.toContain(notice);
  seedRecord(mac.record, { "cards/0/c2.json": cardDoc({ id: "c2", coveredBy: [], title: "Changed later" }) });
  if (reload) mac.home.raw(db => db.run("UPDATE synced SET record_tip = NULL"));
  mac.refresh();
  expect(JSON.parse(list("--json")).cards).toHaveLength(1);
  expect(list()).toContain(notice);
  expect(list()).not.toContain(notice);
});

test("a size failure names the pending close and never commits a partial batch", async () => {
  using mac = computer(Array.from({ length: 25 }, (_, index) => "item-" + index));
  mac.ports.complete = coverageDelivery(() => ({ claude: "# Item" }));
  mac.ports.record = { commit: () => ({ ok: false, reason: "commit too large" }), push: mac.record.push };
  const before = mac.record.tip;
  mac.save(close);
  expect(await mac.send()).toMatchObject({ kind: "problem", reason: expect.stringContaining("too large") });
  expect(mac.record.tip).toBe(before);
  expect(mac.waiting()).toMatchObject([{ held: false, problem: expect.stringContaining("too large") }]);
});

test("unlink ignores a nonexistent extra removal but repairs links lost on the actual board", async () => {
  using mac = computer();
  mac.save({ action: "cover", id: "c1", add: [], remove: ["alpha", "typo"] });
  expect((await mac.send()).kind).toBe("sent");
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
});

test("a legacy writer that already ended the card leaves its missing coverage to replay", async () => {
  using mac = computer();
  mac.save(close);
  seedRecord(mac.record, { "cards/0/c1.json": cardDoc({ id: "c1", status: "done", closed: { by: "Other", at: "2026-12-26", why: "finished" }, coveredBy: ["alpha"] }) });
  await mac.send();
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ closed: { by: "Other" } });
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["alpha"] });
});
