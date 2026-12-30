import { expect, test } from "bun:test";
import { read } from "../hub/open";
import { changePlanners, planning } from "../plan/intents";
import { questionDocPath } from "../plan/kinds";
import type { ChangePlanners } from "../record/next-group";
import { saveChange } from "../record/save-change";
import { stepTo, storeStep, type RecordStep } from "../record/confirmed";
import { storeWrite } from "../record/confirm-write";
import { displacedChanges } from "../record/displaced";
import { unsentChanges } from "../record/unsent";
import type { ChangeKindName } from "../record/change-kinds";
import { sendGroup } from "../sync/send";
import { docOf, fakeRecord, historyOf, recordPhaseOf, seedRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, task } from "./record-factories";

// A sender of an older version on the same computer leaves a revision alone and sends what it can read. So what is saved after
// one is stored in a way it can't read either.

const PROJECT = "p", BOARD = { "meta.json": { layout: 4 }, ...joinedDocs("alpha", [phaseDoc()]), ...joinedDocs("beta", [phaseDoc()]) };
const REVISION = { spec: "alpha", also: ["beta"], request: "r1", filePlans: [], steps: [
  { change: { setPhase: { phase: "1", fields: { title: "Agreed" } } } },
  { change: { addPhase: { fromSpec: "beta", title: "New", tasks: ["Do it"], edges: { work: "setup" } } }, phases: [{ id: "2", file: "phases/phase-2-new.md" }], tasks: ["2.1"] },
] };

function computer(home: ReturnType<typeof hubFolder>) {
  const hub = home.open(), record = fakeRecord();
  seedRecord(record, BOARD);
  valueOf(storeStep(hub, PROJECT, valueOf(stepTo(historyOf(record), PROJECT, undefined, record.tip!, true)) as RecordStep));
  const save = (command: ChangeKindName, args: object) => saveChange({ hub, project: PROJECT, commonDir: "/.git", ...planning }, { command, args }, changePlanners[command](args)!);
  // What an older version makes of a row: it knows the kind as it is stored.
  const stored = () => valueOf(read(hub, db => db.query<{ kind: string }, []>("SELECT kind FROM unsent ORDER BY id").all())).map(({ kind }) => kind);
  const send = (planners: ChangePlanners = planning.planners) => sendGroup({ hub, project: PROJECT, record, history: () => historyOf(record), planners, validate: planning.validate, now: Date.now, bringOlder: async () => new Map(),
    bring: () => ({ kind: "pushed" }), refresh: async () => void storeWrite(hub, PROJECT, historyOf(record), record.tip!, 1) });
  return { hub, record, save, send, stored };
}

const ASK = { spec: "beta", phase: "2", question: "Which one?", at: "2026-12-29T10:00:00Z", by: "me" };

test("what is saved after a revision names one of its specs waits behind it, and arrives after it", async () => {
  using home = hubFolder();
  const { record, save, send, stored, hub } = computer(home);
  expect([save("revise", REVISION), save("ask", ASK), save("setWork", { spec: "alpha", phase: "1", fields: { title: "Last word" } })].map(({ kind }) => kind)).toEqual(["saved", "saved", "saved"]);
  expect(stored()).toEqual(["revise", "behindPlanChange", "behindPlanChange"]);
  expect(valueOf(unsentChanges(hub, PROJECT)).map(({ command }) => command)).toEqual(["revise", "ask", "setWork"]);
  await send();
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ title: "Last word" });
  expect(docOf(record, questionDocPath("beta", "q1"))).toMatchObject({ about: "beta#2", question: "Which one?" });
  expect(save("setWork", { spec: "alpha", phase: "1", fields: { title: "Later" } }).kind).toBe("saved");
  expect(stored(), "nothing goes first any more").toEqual(["setWork"]);
});

test("one that is kept because its phase went to somebody else is itself again, not its envelope", async () => {
  using home = hubFolder();
  const { record, save, send, hub } = computer(home);
  save("addPlaced", { spec: "beta", title: "Mine", edges: { work: "setup" }, tasks: [], at: { id: "2", file: "phases/phase-2-mine.md" } });
  save("setWork", { spec: "beta", phase: "2", fields: { title: "Still mine" } });
  seedRecord(record, joinedDocs("beta", [phaseDoc(), phaseDoc({ id: "2", title: "Theirs", file: "phases/phase-2-theirs.md", tasks: [task({ id: "2.1" })] })]));
  await send();
  expect(recordPhaseOf(record, "beta", "2")).toMatchObject({ title: "Theirs" });
  expect(valueOf(displacedChanges(hub, PROJECT)).map(({ command, args }) => [command, JSON.parse(args).spec])).toEqual([["addPlaced", "beta"], ["setWork", "beta"]]);
});
