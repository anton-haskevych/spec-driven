import { expect, test } from "bun:test";
import { allocate, queueRoom, type SlotQueue } from "../crew/slot-queue";

function trial() {
  let queue: SlotQueue = { tail: 0, rows: [] };
  const clock = { boot: "now", time: 10 };
  const step = (free: number, run?: string, ignore: string[] = []) => {
    const request = run ? { repository: "repo", run, generation: "one", controller: "c", target: "task", key: run } : undefined;
    queue = allocate(queue, clock, free, row => !ignore.includes(row.run), request);
    return queue.rows.filter(r => r.offer).map(r => r.run);
  };
  for (const run of "abbc") step(0, run);
  const room = (run: string) => queueRoom(queue.rows, clock, () => true, 1, { run, repository: "repo", generation: "one" });
  return { clock, step, room, first: () => queue.rows[0]! };
}

test("one position per run, two distinct offers and redeemed crews return behind waiters", () => {
  const t = trial();
  expect(t.step(2, "b")).toEqual(["a", "b"]);
  const id = t.first().offer?.id;
  expect(t.step(2, "a")).toEqual(["a", "b"]);
  expect(t.first().offer?.id).toBe(id);
  expect(t.step(2, "a", ["a"])).toEqual(["b", "c"]);
});

test("two unused turns expire in order and a returning recipient joins the tail", () => {
  const t = trial();
  expect(t.room("b")).toMatchObject({ rank: 2, available: 0 });
  expect(t.step(1)).toEqual(["a"]);
  expect(t.room("a")).toMatchObject({ offered: true, available: 1 });
  expect(t.room("b")).toMatchObject({ rank: 1, available: 0 });
  t.clock.time = t.first().offer!.until;
  expect(t.room("b")).toMatchObject({ rank: 1, available: 1 });
  expect(t.step(1, "a")).toEqual(["b"]);
  t.clock.time = t.first().offer!.until;
  expect(t.step(1)).toEqual(["c"]);
  t.clock.boot = "new";
  expect(t.step(1)).toEqual(["a"]);
});
