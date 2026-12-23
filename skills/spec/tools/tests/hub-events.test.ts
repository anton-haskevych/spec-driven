import { expect, test } from "bun:test";
import { bookkeeping } from "../hub/change";
import { eventsAfter } from "../hub/events";
import { waitForEvents } from "../hub/wait";
import { hubFolder, say, valueOf } from "./hub-fixture";

const DAY = 24 * 60 * 60 * 1000;

test("events come back in order after a number, with everything they said", () => {
  using home = hubFolder();
  const hub = home.open();
  const full = { spec: "tags", phase: "4", person: "Taras", bySession: "a", toSession: "b" };
  valueOf(say(hub, "one"));
  valueOf(say(hub, "two", full));
  const news = valueOf(eventsAfter(hub, { hub: hub.id, seq: 1 }));
  expect(news).toEqual({ reload: false, next: { hub: hub.id, seq: 2 }, events: [{ seq: 2, at: expect.any(Number), project: "p", kind: "worker-started", text: "two", ...full }] });
  expect(valueOf(eventsAfter(hub, news.next)).events).toEqual([]);
});

test("a wait passes over what is not wanted or not known, and ends with the first wanted event", async () => {
  using home = hubFolder();
  const [reader, writer] = [home.open(), home.open()];
  const wanted = { wanted: (event: { spec?: string }) => event.spec === "tags", everyMs: 1 };
  valueOf(say(writer, "other", { spec: "people" }));
  home.raw((db) => db.run("INSERT INTO events (at, project, spec, kind, text) VALUES (1, 'p', 'tags', 'from-a-newer-plugin', 'x')"));
  const quiet = valueOf(await waitForEvents(reader, { hub: reader.id, seq: 0 }, { ...wanted, timeoutMs: 0 }));
  expect(quiet).toEqual({ reload: false, events: [], next: { hub: reader.id, seq: 2 } });

  const waiting = waitForEvents(reader, quiet.next, wanted);
  valueOf(say(writer, "still other", { spec: "people" }));
  await Bun.sleep(5);
  valueOf(say(writer, "mine", { spec: "tags" }));
  const news = valueOf(await waiting);
  expect(news.events.map(({ text }) => text)).toEqual(["mine"]);
  expect(news.next.seq).toBe(4);
});

test("events are kept 14 days, and only a reader that missed some starts over", () => {
  using home = hubFolder();
  const hub = home.open();
  for (const text of ["a", "b", "c"]) valueOf(say(hub, text));
  const at = (seq: number) => ({ hub: hub.id, seq });
  const reload = { reload: true, events: [], next: at(3) };
  home.raw((db) => db.run("UPDATE events SET at = at - ? WHERE seq = 1", [15 * DAY]));

  valueOf(bookkeeping.pruneEvents(hub, Date.now()));
  expect(valueOf(eventsAfter(hub, at(0)))).toEqual(reload);
  expect(valueOf(eventsAfter(hub, at(1))).events.map(({ text }) => text)).toEqual(["b", "c"]);
  expect(valueOf(eventsAfter(hub, { hub: "a replaced hub", seq: 3 }))).toEqual(reload);

  valueOf(bookkeeping.pruneEvents(hub, Date.now() + 30 * DAY));
  expect(valueOf(eventsAfter(hub, at(3)))).toEqual({ reload: false, events: [], next: at(3) });
  valueOf(say(hub, "d"));
  expect(valueOf(eventsAfter(hub, at(3))).events.map(({ text }) => text)).toEqual(["d"]);
});
