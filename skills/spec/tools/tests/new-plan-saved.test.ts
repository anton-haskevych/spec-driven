import { expect, test } from "bun:test";
import { deliveryPlanners, planning } from "../plan/intents";
import { read } from "../hub/open";
import { registrationOf } from "../sessions/registration";
import { endLater } from "../sessions/closings";
import { sessionDocPath, type SessionActor } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { crewId } from "../runtime/identity";
import { saveChange } from "../record/save-change";
import type { ChangeKindName } from "../record/change-kinds";
import { stepTo, storeStep, type RecordStep } from "../record/confirmed";
import { storeWrite } from "../record/confirm-write";
import { displacedChanges } from "../record/displaced";
import { unsentChanges } from "../record/unsent";
import { sendGroup } from "../sync/send";
import { sendPlanning } from "../sync/sender-ports";
import { publishable } from "../sync/publish-live";
import { affectsSpec } from "../close/board";
import { viewOfTexts } from "../record/view";
import { docOf, fakeRecord, historyOf, recordPhaseOf, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { cardDoc, joinedDocs, phaseDoc, sessionDoc, sourceDoc, specDoc, task } from "./record-factories";

// A new plan and a session's document on their way: saved here, and something else lands first.

const PROJECT = "p", ME: SessionActor = { ref: legacyClaudeRef("s1"), host: "mac" }, AT = "2026-12-29T10:00:00Z";
const PHASES = [phaseDoc(), phaseDoc({ id: "2", file: "phases/phase-2.md", tasks: [task({ id: "2.1" })] })];
const NEW = { spec: "beta", plan: specDoc({ name: "beta", phases: ["1", "2"], joinedAt: AT }), phases: PHASES, card: { title: "Beta" } };
const REGISTERED = registrationOf({ ...ME, who: "anton", tree: "main" }, AT, { spec: "beta", mode: "prep", title: "prep beta" });

function computer(home: ReturnType<typeof hubFolder>) {
  const hub = home.open(), record = fakeRecord();
  seedRecord(record, { "meta.json": { layout: 4 }, ...joinedDocs("alpha", [phaseDoc()]) });
  valueOf(storeStep(hub, PROJECT, valueOf(stepTo(historyOf(record), PROJECT, undefined, record.tip!, true)) as RecordStep));
  const save = (command: ChangeKindName, args: unknown) => saveChange({ hub, project: PROJECT, commonDir: "/.git", ...planning }, { command, args, actor: ME }, planning.planners[command]!(args, ME)!).kind;
  const send = (planners = sendPlanning.planners) => sendGroup({ ...sendPlanning, planners, hub, project: PROJECT, record, history: () => historyOf(record), now: Date.now, bringOlder: async () => new Map(),
    bring: () => ({ kind: "pushed" }), refresh: async () => void storeWrite(hub, PROJECT, historyOf(record), record.tip!, 1) });
  return { hub, record, save, send, waiting: () => valueOf(unsentChanges(hub, PROJECT)), kept: () => valueOf(displacedChanges(hub, PROJECT)).map(({ command }) => command) };
}

test("a new plan arrives with its card, under a number that is free by then", async () => {
  using home = hubFolder();
  const { record, save, send, waiting } = computer(home);
  expect([save("newPlan", NEW), save("setWork", { spec: "beta", phase: "2", fields: { title: "Better" } })]).toEqual(["saved", "saved"]);
  seedRecord(record, { "cards/0/c1.json": cardDoc({ id: "c1", title: "Somebody else's" }), "sources/c1/a.json": sourceDoc({ card: "c1" }) });
  await send();
  expect(waiting()).toEqual([]);
  expect(recordPhaseOf(record, "beta", "2")).toMatchObject({ title: "Better" });
  expect(docOf(record, "cards/0/c1.json")).toMatchObject({ title: "Somebody else's" });
  expect(docOf(record, "cards/0/c2.json")).toMatchObject({ title: "Beta", coveredBy: ["beta"] });
});

test("when somebody else's plan of that spec is there first, all of mine is kept and none of it reaches theirs", async () => {
  using home = hubFolder();
  const { record, save, send, waiting, kept } = computer(home);
  const theirs = joinedDocs("beta", [phaseDoc({ title: "Theirs" })]);
  // The first is about a phase that both plans have, the second about one that only mine has.
  expect([save("newPlan", NEW), ...["1", "2"].map((phase) => save("setWork", { spec: "beta", phase, fields: { title: "Mine" } }))]).toEqual(["saved", "saved", "saved"]);
  seedRecord(record, theirs);
  await send();
  expect([waiting(), kept()]).toEqual([[], ["newPlan", "setWork", "setWork"]]);
  expect(recordPhaseOf(record, "beta", "1")).toEqual(theirs["specs/beta/phases/1.json"]);
});

test("a registration arrives with what the session said, also after it wrote something newer", async () => {
  using home = hubFolder();
  const { record, save, send } = computer(home), path = sessionDocPath(ME.ref);
  expect(save("session", REGISTERED)).toBe("saved");
  const newer = sessionDoc({ ...ME, who: "anton", mode: "execute", tree: "main", lastWriteAt: "2026-12-29T10:00:30Z" });
  seedRecord(record, { [path]: newer });
  await send();
  expect(docOf(record, path)).toMatchObject({ mode: "prep", spec: "beta", title: "prep beta", lastWriteAt: newer.lastWriteAt });
});

test("a registration says nothing about its spec's plan, and goes with its session", async () => {
  using home = hubFolder();
  const { hub, record, save, send, waiting } = computer(home), { session: _new, ...older } = deliveryPlanners;
  save("session", REGISTERED);
  expect(affectsSpec(waiting()[0]!, "beta", viewOfTexts(new Map(), { kind: "absent" }))).toBeFalse();
  expect(publishable(hub, PROJECT, [])?.blocked.has("beta")).toBeFalse();
  // An older version leaves it alone, so the end of the session doesn't wait for it.
  await send(older as typeof deliveryPlanners);
  expect(waiting()).toHaveLength(1);
  valueOf(endLater(hub, { project: PROJECT, commonDir: "/.git", session: crewId(ME.ref), person: "anton", host: "mac" }, Date.now()));
  await send();
  expect([waiting(), docOf(record, sessionDocPath(ME.ref))]).toEqual([[], undefined]);
  expect(valueOf(read(hub, (db) => db.query("SELECT 1 FROM closings").all()))).toHaveLength(1);
});
