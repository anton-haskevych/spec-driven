import { expect, test } from "bun:test";
import { change } from "../hub/change";
import { changeWords } from "../record/change-words";
import { changesAt } from "../record/changes-here";
import { saveListener } from "../sessions/listeners";
import { hubFolder, valueOf } from "./hub-fixture";

const DAY = 24 * 60 * 60_000, OPEN = new Set(["me", "open"]);

function computer() {
  const home = hubFolder(), hub = home.open();
  const changes = changesAt({ project: "crm", commonDir: "/crm/.git", on: (work) => work(hub), start() {}, pause: async () => {}, isThere: () => false });
  return {
    hub, changes,
    drop: (toSession: string | undefined, text: string, age = 0) => {
      valueOf(change(hub, () => ({ ok: true, value: undefined, events: [{ project: "crm", kind: "change-dropped", text: `${text} was not kept: Taras closed it.`, ...(toSession !== undefined && { toSession }) }] })));
      home.raw((db) => db.run("UPDATE events SET at = at - ? WHERE seq = (SELECT max(seq) FROM events)", [age]));
    },
    hears: (session: string | undefined, open: ReadonlySet<string> | "unknown" = OPEN, tell = true) => changes.notKept(session, () => open === "unknown" ? undefined : open, tell).map((line) => line.split(" was not kept")[0]),
    [Symbol.dispose]: () => home[Symbol.dispose](),
  };
}

test("a cloud worker is on no list, so its change is nobody else's for a day", () => {
  using mac = computer();
  mac.drop("cloud-1a2b3c4d", "tick on tags 1.1");
  expect(mac.hears("me")).toEqual([]);
  mac.drop("cloud-1a2b3c4d", "tick on tags 1.2", DAY + 1);
  expect(mac.hears("me")).toEqual(["The tick on tags 1.2"]);
});

test("what nobody else will ask for is told once to whoever comes next, also when that one has a hook of its own", () => {
  using mac = computer();
  valueOf(saveListener(mac.hub, { id: "me", project: "crm", spec: "tags" }, undefined, 1));
  mac.drop("me", "set on tags phase 1");
  mac.drop("closed", "card update on c16 (priority p1)");
  mac.drop(undefined, "tick on tags 1.1");
  mac.drop("open", "note on tags phase 2");
  expect(mac.hears("me", OPEN, false)).toEqual(["Your set on tags phase 1", "The card update on c16 (priority p1)", "The tick on tags 1.1"]);
  expect(mac.changes.notKept("me", () => OPEN, true)[1]).toBe("The card update on c16 (priority p1) was not kept: Taras closed it. Session closed made it and is closed. Make it again if it still matters.");
  // Its hook says its own ones as well.
  expect(mac.hears("me")).toEqual(["Your set on tags phase 1"]);
  expect(mac.hears("open")).toEqual(["Your note on tags phase 2"]);
  expect(mac.hears("open")).toEqual([]);
});

test("a session that nobody can judge has a day to ask for itself", () => {
  using mac = computer();
  mac.drop("codex-01a28d5c-6d30-7f22-8b9e-9b9fa64f372a", "new one");
  mac.drop("codex-01a28d5c-6d30-7f22-8b9e-9b9fa64f372a", "old one", DAY + 1000);
  expect(mac.hears("me")).toEqual(["The old one"]);
  mac.drop("closed", "of a Claude session");
  expect(mac.hears("me", "unknown"), "the list of sessions can't be read").toEqual([]);
});

test.each<[string, object, string]>([
  ["task", { spec: "tags", action: "add", phase: "1", texts: ["Written offline", "Twice"] }, 'task add on tags phase 1 ("Written offline", "Twice")'],
  ["set", { spec: "tags", phase: "1", fields: { title: "Names", pr: null } }, "set on tags phase 1 (title Names, pr none)"],
  ["tick", { spec: "tags", phase: "1", task: "1.1", text: "Do the thing", evidence: "a".repeat(40), at: "2026-12-23", session: "s", tree: "/t", unpushed: true }, 'tick on tags 1.1 ("Do the thing")'],
  ["card", { action: "source", source: { card: "c16", quote: "again please", role: "evidence" } }, 'card source on c16 ("again please", role evidence)'],
  ["tickWork", { spec: "tags", task: "2.1", evidence: "checked" }, "tick on tags 2.1"],
  ["addWork", { spec: "tags", title: "Names", edges: {}, tasks: [] }, "add on tags (title Names)"],
  ["setWork", { spec: "tags", phase: "1", fields: { work: "setup" } }, "set on tags phase 1 (work setup)"],
  ["splitWork", { spec: "tags", id: "3", titles: ["Rest"], items: [] }, "split on tags 3 (titles Rest)"],
  ["revise", { spec: "tags", also: ["search"], request: "r", filePlans: [], order: [{ phases: ["2", "1"] }], steps: [{ change: { changeTask: { phase: "1", action: "edit", task: "1.1", text: "Better words" } } }, { change: { addPhase: { title: "Names", tasks: [], edges: {} } }, phases: [{ id: "4", file: "phases/phase-4.md" }] }] },
    'revise on tags (phases 2 1, "Better words", title Names)'],
  ["addPlaced", { spec: "tags", title: "Names", edges: {}, tasks: [], at: { id: "4", file: "phases/phase-4-names.md" } }, "add on tags (title Names)"],
  ["moveWork", { spec: "tags", tasks: ["3.1"], to: "4" }, "move on tags (tasks 3.1, to 4)"],
  ["cardWork", { action: "work", id: "c1", fields: {}, work: "design" }, "cardWork work on c1 (work design)"],
  ["explicit-status", { spec: "tags", key: "status", value: "done" }, "status on tags (value done)"],
  ["confirm-release", { spec: "tags", phase: "2", gate: "publish", pr: "7" }, "deployed on tags phase 2 (gate publish, pr 7)"],
  ["field", { spec: "tags", key: "owner", value: "taras" }, "owner on tags (value taras)"],
  ["note", { spec: "tags", phase: "2", note: "long ".repeat(60), at: "x", by: "y" }, `note on tags phase 2 ("${"long ".repeat(60).slice(0, 159)}…)`],
])("%s says what it was", (command, args, words) => {
  expect(changeWords({ command, args })).toBe(words);
});
