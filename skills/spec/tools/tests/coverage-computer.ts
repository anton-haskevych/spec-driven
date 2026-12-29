import { cardDoc, sourceDoc } from "./record-factories";
import { cardIntentPlan } from "../cards/intent-plan";
import type { CardIntent } from "../cards/intents";
import { changesAt } from "../record/changes-here";
import { createTree } from "./tree";
import { fakeRecordReadPort, historyOf, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { planning } from "../plan/intents";
import { sendGroup, type SendPorts } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { confirmedIn, stepTo, storedTip, storeStep } from "../record/confirmed";

export const close = { action: "close", id: "c1", status: "done", by: "Anton", at: "2026-12-26", why: "delivered" } as const;

export function computer(coveredBy = ["alpha"]) {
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
  const read = { ...fakeRecordReadPort(record), unsent: waiting,
    shared: () => ({ readAt: Date.now(), view: confirmedIn(hub.db, project), unsent: waiting() }) };
  const deps = phaseDeps({ runner: checkout.runner, env: {}, seams: { recordPorts: () => ({ port: record, read, changes }) } });
  const save = (args: CardIntent) => changes.save({ command: "card", args }, cardIntentPlan(args), planning);
  return { home, hub, tree, deps, record, waiting, starts, ports, save, refresh, send: () => sendGroup(ports),
    [Symbol.dispose]() { tree.cleanup(); home[Symbol.dispose](); } };
}
