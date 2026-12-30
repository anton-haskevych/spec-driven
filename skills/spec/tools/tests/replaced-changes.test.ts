import { expect, test } from "bun:test";
import type { Hub } from "../hub/open";
import { bookkeeping } from "../hub/change";
import { changePlanners, planning } from "../plan/intents";
import { phaseDocPath } from "../plan/kinds";
import { replacedBy } from "../plan/replaced-rules";
import type { ChangeKindName } from "../record/change-kinds";
import { stepTo, storedTip, storeStep } from "../record/confirmed";
import { saveChange } from "../record/save-change";
import { serializeDoc } from "../record/document";
import { listen } from "../sessions/listen";
import { newsOf } from "../sessions/news";
import { legacyClaudeRef } from "../sessions/own";
import { stampOps } from "../sessions/stamp";
import { sendGroup } from "../sync/send";
import { shapesOf } from "../sync/who-is-told";
import { fakeRecord, historyOf, recordPhaseOf, seedRecord, type FakeRecord } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc, specDoc, task } from "./record-factories";

// Two people change the same thing. What arrives last counts, and both hear what was replaced.

const PROJECT = "github.com/team/shop";
const PHASES = [phaseDoc({ tasks: ["1.1", "1.2"].map((id) => task({ id, text: "Work " + id })) }), phaseDoc({ id: "2", tasks: [task({ id: "2.1" })] }), phaseDoc({ id: "3", tasks: [task({ id: "3.1" })] })];

function computer(record: FakeRecord, hub: Hub, person: string) {
  const round = () => {
    const step = valueOf(stepTo(historyOf(record), PROJECT, valueOf(storedTip(hub, PROJECT)), record.tip!, true));
    if (typeof step !== "string") valueOf(storeStep(hub, PROJECT, step));
    valueOf(bookkeeping.markRead(hub, PROJECT, { record: 1, claims: 1 }));
  };
  valueOf(bookkeeping.rememberClone(hub, { commonDir: "/shop/.git", mainDir: "/shop", origin: "git@github.com:team/shop.git" }));
  round();
  return {
    round,
    follows: (session: string) => valueOf(listen(hub, PROJECT, session, { spec: "alpha" })),
    save(session: string, command: ChangeKindName, args: object) {
      const actor = { ref: legacyClaudeRef(session), host: `${person}-mac` }, given = { spec: "alpha", ...args };
      expect(saveChange({ hub, project: PROJECT, commonDir: "/shop/.git", ...planning }, { command, args: given, actor, facts: { ...actor, who: person, tree: "shop" } }, changePlanners[command](given, actor)!).kind).toBe("saved");
    },
    send: () => sendGroup({ hub, project: PROJECT, record: { push: record.push, commit: (base, changes, message) => record.commit(base, changes, `${message}\nPerson: ${person}`) }, history: () => historyOf(record), ...planning, now: Date.now, bringOlder: async () => new Map(), bring: () => ({ kind: "pushed" }),
      stamp: ({ facts, madeAt }, view, ops) => facts ? stampOps(view, facts, new Date(madeAt), ops) : [], refresh: async () => void round() }),
    // Of what it hears, the lines about replaced and left out changes.
    async hears(session: string) {
      const news = valueOf(await newsOf(hub, session));
      valueOf(news?.heard() ?? { ok: true, value: undefined });
      return (news?.text ?? "").replace("spec-driven news: ", "").split("\n- ").filter((line) => /replaced|left something out/.test(line));
    },
  };
}

function team() {
  const homes = [hubFolder(), hubFolder()] as const, record = fakeRecord();
  seedRecord(record, { "meta.json": { layout: 4 }, ...joinedDocs("alpha", PHASES) });
  const [anton, taras] = [computer(record, homes[0].open(), "anton"), computer(record, homes[1].open(), "taras")];
  anton.follows("a");
  taras.follows("t");
  return { record, anton, taras, [Symbol.dispose]: () => homes.forEach((home) => home[Symbol.dispose]()) };
}

test("the older edit that arrives last counts, and both hear once what it replaced", async () => {
  using on = team();
  const { record, anton, taras } = on;
  anton.save("a", "setWork", { phase: "1", fields: { title: "Anton's" } });
  taras.save("t", "setWork", { phase: "1", fields: { title: "Taras's", outcome: "Only Taras changed this." } });
  await taras.send();
  await anton.send();
  taras.round();
  expect(recordPhaseOf(record, "alpha", "1")).toMatchObject({ title: "Anton's", outcome: "Only Taras changed this." });
  expect(await anton.hears("a")).toEqual(['Your change to the title in phase 1 of alpha replaced taras\'s. Theirs was: "Taras\'s"']);
  expect(await taras.hears("t")).toEqual(['anton\'s change to the title in phase 1 of alpha replaced yours. Yours was: "Taras\'s"']);
  expect([await anton.hears("a"), await taras.hears("t")]).toEqual([[], []]);
});

test("nobody hears of a replacement when both said the same, changed different things or had seen it", async () => {
  using on = team();
  const { anton, taras } = on;
  anton.save("a", "task", { phase: "1", action: "edit", task: "1.1", text: "The same" });
  taras.save("t", "task", { phase: "1", action: "edit", task: "1.1", text: "The same" });
  taras.save("t", "task", { phase: "1", action: "edit", task: "1.2", text: "Taras's" });
  await taras.send();
  await anton.send();
  // Anton has read it by now. The second of their own two edits had seen the first.
  anton.save("a", "task", { phase: "1", action: "edit", task: "1.2", text: "Anton's" });
  anton.save("a", "task", { phase: "1", action: "edit", task: "1.2", text: "Anton's own correction" });
  await anton.send();
  taras.round();
  expect([await anton.hears("a"), await taras.hears("t")]).toEqual([[], []]);
});

test("the words of a task, its phase and what a phase waits for are told too, each with who had changed it last", async () => {
  using on = team();
  const { anton, taras } = on;
  anton.follows("b");
  anton.save("a", "task", { phase: "1", action: "edit", task: "1.1", text: "Anton's" });
  anton.save("b", "setWork", { phase: "2", fields: { needs: ["3"] } });
  anton.save("b", "setWork", { phase: "3", fields: { sameFilesAs: ["1"] } });
  taras.save("t", "task", { phase: "1", action: "edit", task: "1.1", text: "First try" });
  taras.save("t", "task", { phase: "1", action: "edit", task: "1.1", text: "Taras's" });
  taras.save("t", "setWork", { phase: "2", fields: { needs: ["1"] } });
  taras.save("t", "setWork", { phase: "3", fields: { needs: ["1"] } });
  await taras.send();
  await anton.send();
  taras.round();
  expect(await anton.hears("a")).toEqual(['Your change to task 1.1 in phase 1 of alpha replaced taras\'s. Theirs was: "Taras\'s"']);
  expect(await anton.hears("b"), "in phase 3 both waits stay").toEqual(['Your change to what it waits for in phase 2 of alpha replaced taras\'s. Theirs was: "needs 1"']);
  expect(await taras.hears("t")).toEqual(['anton\'s change to task 1.1 in phase 1 of alpha replaced yours. Yours was: "Taras\'s"', 'anton\'s change to what it waits for in phase 2 of alpha replaced yours. Yours was: "needs 1"']);
});

const shapes = (docs: Record<string, unknown>) => shapesOf(Object.keys(docs), (path) => docs[path]);
const replaced = (seen: Record<string, unknown>, before: Record<string, unknown>, after: Record<string, unknown>) =>
  replacedBy(shapes(seen), shapes(before), shapes(after)).map(({ spec, phase, what, was }) => [spec, phase, what, was]);
const spec = (phases: string[], preferredOrder: string[][]) => ({ "specs/alpha/spec.json": specDoc({ name: "alpha", phases, preferredOrder }) });

test("another order counts, and phases that came or went meanwhile are no other order", () => {
  const seen = spec(["1", "2", "3"], [["1"], ["2"], ["3"]]);
  expect(replaced(seen, spec(["1", "2", "3", "4"], [["1"], ["2"], ["3"], ["4"]]), spec(["2", "3", "4"], [["2"], ["3"], ["4"]]))).toEqual([]);
  expect(replaced(seen, spec(["1", "2", "3"], [["3"], ["1", "2"]]), spec(["1", "2", "3"], [["2"], ["1"], ["3"]]))).toEqual([["alpha", undefined, "the order of the phases", "3 then 1 = 2"]]);
});

test("a task keeps its new words on the way to another spec, and two people can't both say where it belongs", () => {
  const phase = (id: string, ...tasks: [string, string][]) => ({ [phaseDocPath("alpha", id)]: phaseDoc({ id, tasks: tasks.map(([task_, text]) => task({ id: task_, text })) }) });
  const beta = (...texts: string[]) => ({ [phaseDocPath("beta", "1")]: phaseDoc({ tasks: texts.map((text, n) => task({ id: `1.${n + 1}`, text })) }) });
  expect(replaced({ ...phase("1", ["1.1", "Old"]), ...beta() }, { ...phase("1", ["1.1", "Theirs"]), ...beta() }, { ...phase("1"), ...beta("Theirs") })).toEqual([]);
  expect(replaced({ ...phase("1", ["1.1", "Old"]), ...beta() }, { ...phase("1", ["1.1", "Theirs"]), ...beta() }, { ...phase("1"), ...beta() })).toEqual([["alpha", "1", "task 1.1", "Theirs"]]);
  expect(replaced({ ...phase("1", ["1.1", "Old"]), ...phase("2"), ...phase("3") }, { ...phase("1"), ...phase("2", ["1.1", "Old"]), ...phase("3") }, { ...phase("1"), ...phase("2"), ...phase("3", ["1.1", "Old"]) }))
    .toEqual([["alpha", "2", "the phase of task 1.1", "2"]]);
});

test("a revision's author hears what it left out because it was finished after they saved it", async () => {
  using on = team();
  const { record, anton } = on;
  anton.save("a", "revise", { also: [], request: "r1", filePlans: [], steps: [{ change: { moveTasks: { fromPhase: "1", toPhase: "2", tasks: ["1.1", "1.2"] } } }] });
  record.landFromAnotherMachine([{ path: phaseDocPath("alpha", "1"), text: serializeDoc({ ...PHASES[0], tasks: PHASES[0]!.tasks.map((each) => each.id === "1.1" ? { ...each, done: true, evidence: "seen" } : each) }) }]);
  await anton.send();
  expect(await anton.hears("a")).toEqual(["Your revision of alpha left something out: 1.1 was finished meanwhile, so it stays in phase 1."]);
});
