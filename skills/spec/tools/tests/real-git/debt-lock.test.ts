import { expect, test } from "bun:test";
import type { Finding } from "./debt-scan";
import { checkCurrent, checkLock, debtLock, formatLock, lockPath, parseLock, pruneLock } from "./debt-lock";

function site(caller: string, path = "skills/a.git.test.ts"): Finding {
  const rule = "process";
  const operation = "spawn#123";
  return { key: JSON.stringify([rule, path, caller, operation]), path, caller, rule, operation, blocking: true, line: 1, tests: [path] };
}

const first = site("first");
const extra = site("extra");
const other = site("other", "skills/b.ts");
const base = debtLock([first, other]);

test("an exempt file cannot hide a new site, duplicate or swap, even with a matching proposal", () => {
  for (const scan of [[first, other, extra], [first, other, first], [extra, other]]) {
    expect(checkCurrent(scan, base)).not.toHaveLength(0);
    expect(checkLock(scan, debtLock(scan), base)).not.toHaveLength(0);
    expect(() => pruneLock(scan, base, base)).toThrow();
  }
});

test("only scan-backed reductions can be pruned and no check mutates the proposal", () => {
  const before = formatLock(base);
  const scan = [{ ...first, line: 90 }, { ...extra, blocking: false }];
  expect(checkLock(scan, base, base)).not.toHaveLength(0);
  const smaller = pruneLock(scan, base, base);
  expect(checkLock(scan, smaller, base)).toEqual([]);
  expect(checkLock([first, other], smaller, base)).not.toHaveLength(0);
  expect(() => pruneLock([first, other], smaller, base)).toThrow();
  expect(formatLock(base)).toBe(before);
});

test("incremental scans detect deletions in scope and reject raised caps anywhere", () => {
  const paths = [first.path];
  expect(checkLock([first], base, base, paths)).toEqual([]);
  expect(checkLock([], base, base, paths)).not.toHaveLength(0);
  expect(checkLock([first], debtLock([first, other, other]), base, paths)).not.toHaveLength(0);
});

test("lock files round trip deterministically and reject invalid or ambiguous entries", () => {
  const lock = debtLock([other, first, other]);
  expect(formatLock(lock)).toBe(formatLock(debtLock([first, other, other])));
  const entries = parseLock(formatLock(lock)).entries;
  expect(entries.map(({ key, count }) => [lockPath(key), count])).toEqual([[first.path, 1], [other.path, 2]]);
  const row = { key: first.key, count: 1 };
  for (const invalid of ["", "null", "[]", '{"version":1}', '{"version":2,"entries":[]}']) {
    expect(() => parseLock(invalid)).toThrow();
  }
  for (const rows of [[row, row], entries.toReversed(), [{ key: "broken", count: 1 }], [{ key: site("invalid", "../a.ts").key, count: 1 }],
    ...[0, -1, 1.5, "1", 1e20].map(count => [{ ...row, count }])]) {
    expect(() => parseLock(JSON.stringify({ version: 1, entries: rows }))).toThrow();
  }
});
