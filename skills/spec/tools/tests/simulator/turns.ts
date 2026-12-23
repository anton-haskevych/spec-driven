import { setSystemTime } from "bun:test";
import { processes, type Process } from "./processes";

// Processes that take turns, and the time that passes between them. A test that uses it gives the real time back at its end.
export function turns() {
  let now = Date.parse("2026-12-23T10:00:00Z");
  const pass = (ms: number) => { setSystemTime(new Date(now += ms)); };
  pass(0);
  const jobs = processes(), due = new Map<string, number>();
  return {
    jobs, pass,
    now: () => now,
    // Stops the process until the steps let it go on. The time it wanted to wait has passed then, or more.
    async wait(self: Process, ms: number) {
      const until = now + ms;
      due.set(self.id, until);
      await self.outside("waits");
      if (now < until) pass(until - now);
    },
    // Whoever is due first, until nobody waits for anything.
    async letRun() {
      for (let steps = 0; jobs.waiting().length > 0; steps++) {
        if (steps > 2_000) throw Error("it never comes to an end: " + jobs.waiting().map(({ by }) => by).join(", "));
        const [next] = jobs.waiting().toSorted((one, other) => due.get(one.id)! - due.get(other.id)!);
        await jobs.advance(next!.id);
      }
    },
  };
}
