import { expect, test } from "bun:test";
import { lastWorkLine, type LastWork } from "../context/last-work";

const NOW = new Date("2026-12-23T18:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 60 * 60_000).toISOString();
const line = (facts: Partial<LastWork>) => lastWorkLine({ phase: "4", tasks: { done: 5, total: 8 }, next: "4.6 the import test", claimsRead: true, now: NOW, ...facts });

test("a phase nobody holds was stopped, however recent", () => {
  expect(line({ sign: { who: "Taras", at: hoursAgo(6) } })).toBe("Taras stopped here 6h ago: phase 4, 5 of 8 tasks. Next: 4.6 the import test.");
  expect(line({ sign: { who: "Taras", at: hoursAgo(1 / 6) } })).toStartWith("Taras stopped here 10m ago:");
  expect(line({ sign: { who: "Anton", at: hoursAgo(6) }, me: "Anton" })).toStartWith("You stopped here 6h ago:");
});

test("without the claims nobody can say that work stopped", () => {
  expect(line({ sign: { who: "Taras", at: hoursAgo(6) }, claimsRead: false })).toStartWith("Taras last worked here 6h ago:");
});

test("a held phase is never called stopped, and says how to take it", () => {
  const holder = { who: "Taras", host: "tmac" };
  expect(line({ holder, sign: { who: "Taras", at: hoursAgo(6) } }))
    .toBe('Taras still holds phase 4 on tmac, last sign 6h ago: 5 of 8 tasks. Next: 4.6 the import test. Say "continue" to go on where it stopped.');
  expect(line({ holder, sign: { who: "Taras", at: hoursAgo(0.5) } })).toStartWith("Taras holds phase 4 on tmac and may still be working, last sign 30m ago:");
  expect(line({ holder, sign: { who: "Taras", at: hoursAgo(0.5) } })).toEndWith('Ask first, or say "take it over" to take it anyway.');
  const local = line({ holder: { who: "tags execute 4" } });
  expect(local).toStartWith("tags execute 4 still holds phase 4: 5 of 8 tasks.");
  expect(local).not.toContain('Say "continue"');
  const lost = line({ holder: { ...holder, displaced: true }, sign: { who: "Taras", at: hoursAgo(6) } });
  expect(lost).toContain("Taras still holds phase 4");
  expect(lost).not.toContain('Say "continue"');
});

test("work that never left the other machine is named, and a phase nobody touched says nothing", () => {
  const sign = { who: "Taras", at: hoursAgo(6) };
  expect(line({ sign, left: { host: "tmac", ahead: 2, edited: 1 } })).toEndWith("Next: 4.6 the import test. Not pushed from tmac: 2 commits, 1 edited file.");
  expect(line({ sign, left: { host: "tmac", ahead: 0, edited: 0 } })).toEndWith("Next: 4.6 the import test.");
  expect(line({ sign, next: undefined, tasks: undefined })).toBe("Taras stopped here 6h ago: phase 4.");
  expect(line({})).toBeUndefined();
});
