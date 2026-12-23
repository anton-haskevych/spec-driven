import { expect, test } from "bun:test";
import { bookkeeping, change } from "../hub/change";
import type { Hub } from "../hub/open";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { stepTo, storedTip, storeStep } from "../record/confirmed";
import { serializeDoc } from "../record/document";
import { listen } from "../sessions/listen";
import { newsOf } from "../sessions/news";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeRecord, historyOf } from "./fake-record";
import { hubFolder, valueOf } from "./hub-fixture";
import { phaseDoc, questionDoc, specDoc, task } from "./record-factories";

const PROJECT = "github.com/team/shop";

const tags = (rest: Parameters<typeof phaseDoc>[0] = {}) => phaseDoc({ id: "7", needsMerged: ["search#2"], tasks: [task({ id: "7.1", text: "Import" })], ...rest });
const search = (rest: Parameters<typeof phaseDoc>[0] = {}) => phaseDoc({ id: "2", tasks: [task({ id: "2.1", done: true })], ...rest });

// A board with two specs, and a hub that reads it when `round` runs.
function team() {
  const home = hubFolder(), record = fakeRecord();
  let hub = home.open();
  const write = (session: string | undefined, docs: Record<string, unknown>) => record.landFromAnotherMachine([
    ...Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })),
    ...session === undefined ? [] : [{ path: sessionDocPath(legacyClaudeRef(session)), text: serializeDoc({ wrote: record.commits.size }) }],
  ]);
  write(undefined, { [specDocPath("tags")]: specDoc({ name: "tags", phases: ["7"] }), [phaseDocPath("tags", "7")]: tags(),
    [specDocPath("search")]: specDoc({ name: "search", phases: ["2"] }), [phaseDocPath("search", "2")]: search() });
  const readBoard = () => {
    const step = valueOf(stepTo(historyOf(record), PROJECT, valueOf(storedTip(hub, PROJECT)), record.tip!, true));
    if (typeof step !== "string") valueOf(storeStep(hub, PROJECT, step));
  };
  const round = () => { readBoard(); valueOf(bookkeeping.markRead(hub, PROJECT, { record: 1, claims: 1 })); };
  const useHub = (next: Hub) => {
    hub = next;
    change(hub, (db) => (db.run("INSERT OR REPLACE INTO projects (id, remote) VALUES (?, ?)", [PROJECT, PROJECT]), { ok: true, value: undefined, events: "bookkeeping" }));
  };
  useHub(hub);
  // What the session's hook prints, and whether it lived long enough to save that.
  const hears = async (session: string, dies = false) => {
    const news = valueOf(await newsOf(hub, session));
    if (!dies) valueOf(news?.heard() ?? { ok: true, value: undefined });
    return news?.text;
  };
  return { home, write, readBoard, round, hears, useHub, hub: () => hub, follows: (session: string, phase?: string) => valueOf(listen(hub, PROJECT, session, { spec: "tags", ...(phase !== undefined && { phase }) })), [Symbol.dispose]: () => home[Symbol.dispose]() };
}

const deployed = search({ deployed: "2026-12-23" });

test("a session hears once what others changed, with their name, and never its own changes", async () => {
  using on = team();
  on.round();
  on.follows("me", "7");
  expect(await on.hears("me")).toBeUndefined();
  on.write("me", { [phaseDocPath("tags", "7")]: tags({ tasks: [task({ id: "7.1", text: "Import CSV" })] }) });
  on.round();
  expect(await on.hears("me")).toBeUndefined();
  on.write("other", { [phaseDocPath("tags", "7")]: tags({ tasks: [task({ id: "7.1", text: "Import CSV with quotes" })] }) });
  on.round();
  const line = 'spec-driven news: anton changed phase 7 of tags: 7.1 reworded, "Import CSV with quotes".';
  expect(await on.hears("me", true)).toBe(line);
  expect(await on.hears("me"), "the hook died before it saved that").toBe(line);
  expect(await on.hears("me")).toBeUndefined();
  expect(await on.hears("stranger")).toBeUndefined();
});

test("what it needs from another spec reaches it, and several facts make a list", async () => {
  using on = team();
  on.round();
  on.follows("me", "7");
  on.write(undefined, { [phaseDocPath("search", "2")]: deployed, [questionDocPath("tags", "q1")]: questionDoc({ about: "tags#7", answer: { text: "Keep both", by: "Taras", at: "2026-12-23T10:00:00-08:00" } }) });
  on.round();
  expect(await on.hears("me")).toBe('spec-driven news: \n- Taras answered q1 on phase 7 of tags: "Keep both"\n- Phase 2 of search is deployed. Your phase 7 waited for it.');
});

test("a change between saying what it works on and reading the plan is told, and following again loses nothing", async () => {
  using on = team();
  on.round();
  on.follows("me");
  on.write("other", { [phaseDocPath("search", "2")]: deployed });
  on.round();
  on.follows("me", "7");
  expect(await on.hears("me")).toContain("Phase 2 of search is deployed.");
});

test("after a rebuild it waits until board and claims were read, then hears what changed meanwhile", async () => {
  using on = team();
  using next = hubFolder();
  on.round();
  on.follows("me", "7");
  const kept = on.hub().db.query<Record<string, string | number | null>, []>("SELECT * FROM listeners").get()!;
  on.useHub(next.open());
  change(on.hub(), (db) => (db.run(`INSERT INTO listeners (${Object.keys(kept).join(", ")}) VALUES (${Object.keys(kept).map(() => "?").join(", ")})`, Object.values(kept)), { ok: true, value: undefined, events: "bookkeeping" }));
  on.write("other", { [phaseDocPath("search", "2")]: deployed });
  expect(await on.hears("me")).toBeUndefined();
  on.readBoard();
  expect(await on.hears("me"), "who holds the phase is not known yet").toBeUndefined();
  on.round();
  expect(await on.hears("me")).toBe("spec-driven news: Phase 2 of search is deployed. Your phase 7 waited for it.");
  expect(await on.hears("me")).toBeUndefined();
});

test("a change of its own that was not kept is told by its hook alone", async () => {
  using on = team();
  on.round();
  on.follows("me", "7");
  valueOf(change(on.hub(), () => ({ ok: true, value: undefined, events: [{ project: PROJECT, kind: "change-dropped", toSession: "me", text: "Your tick on tags 7.1 was not kept: Taras closed it." }] })));
  expect(await on.hears("other")).toBeUndefined();
  expect(await on.hears("me")).toContain("was not kept");
  expect(await on.hears("me")).toBeUndefined();
});
