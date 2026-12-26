import { expect, test } from "bun:test";
import { cardIntentPlan, type CardIntent } from "../cards/intents";
import { planning } from "../plan/intents";
import { changesAt } from "../record/changes-here";
import { stepTo, storedTip, storeStep } from "../record/confirmed";
import { sendGroup, type SendPorts } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { docOf, fakeRecordReadPort, historyOf, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { cardDoc, sourceDoc } from "./record-factories";
import { createTree } from "./tree";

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
