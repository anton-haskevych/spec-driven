import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Finding } from "./debt-scan";

export interface DebtLock {
  version: 1;
  entries: { key: string; count: number }[];
}

export function lockPath(key: string): string {
  const parts = parseJson(key);
  if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(s => typeof s === "string" && s.trim())
    || JSON.stringify(parts) !== key || /(?:^|\/)\.{0,2}(?:\/|$)|\\/.test(parts[1])) {
    throw Error(`Invalid test debt key ${key}`);
  }
  return parts[1];
}

export function parseLock(text: string): DebtLock {
  const value = parseJson(text);
  if (!isRecord(value) || Object.keys(value).length !== 2 || value.version !== 1 || !Array.isArray(value.entries)) {
    throw Error("Invalid test debt lock, expected version 1 and an entries array");
  }
  let previous = "";
  const entries = value.entries.map((entry: unknown, i) => {
    if (!isRecord(entry) || Object.keys(entry).length !== 2 || typeof entry.key !== "string" || entry.key <= previous
      || typeof entry.count !== "number" || !Number.isSafeInteger(entry.count) || entry.count <= 0) {
      throw Error(`Invalid test debt entry ${i + 1}, expected strictly sorted unique keys with positive counts`);
    }
    lockPath(entry.key);
    previous = entry.key;
    return { key: entry.key, count: entry.count };
  });
  return { version: 1, entries };
}

export function formatLock(lock: DebtLock): string {
  // One line per site keeps reductions reviewable.
  const rows = lock.entries.map(entry => `    ${JSON.stringify(entry)}`);
  return `{\n  "version": 1,\n  "entries": [\n${rows.join(",\n")}\n  ]\n}\n`;
}

export function debtLock(scan: readonly Finding[]): DebtLock {
  const counts = new Map<string, number>();
  for (const { key, blocking } of scan) if (blocking) counts.set(key, (counts.get(key) ?? 0) + 1);
  return { version: 1, entries: [...counts.keys()].sort().map(key => ({ key, count: counts.get(key)! })) };
}

function compare(actual: DebtLock, allowed: DebtLock, equal: boolean, paths?: readonly string[]): string[] {
  const scope = paths && new Set(paths);
  const remaining = new Map(allowed.entries.map(({ key, count }) => [key, count]));
  const errors: string[] = [];
  for (const { key, count } of actual.entries) {
    const cap = remaining.get(key) ?? 0;
    remaining.delete(key);
    if (count > cap) errors.push(`${key} has ${count}, ${equal ? "lock" : "trusted base"} allows ${cap}`);
    if (equal && count < cap) errors.push(`Stale test debt ${key}, found ${count} but locked ${cap}`);
  }
  if (equal) for (const [key, count] of remaining) {
    if (!scope || scope.has(lockPath(key))) errors.push(`Stale test debt ${key}, found 0 but locked ${count}`);
  }
  return errors;
}

// Local scans omit untouched files. A missing occurrence still matters for every scanned or deleted path.
export function checkCurrent(scan: readonly Finding[], proposed: DebtLock, paths?: readonly string[]): string[] {
  return compare(debtLock(scan), proposed, true, paths);
}

export function checkLock(scan: readonly Finding[], proposed: DebtLock, base: DebtLock, paths?: readonly string[]): string[] {
  return [...checkCurrent(scan, proposed, paths), ...compare(proposed, base, false)];
}

// Full scans only. Never restore a removed cap or turn a new site into an exemption.
export function pruneLock(scan: readonly Finding[], proposed: DebtLock, base: DebtLock): DebtLock {
  const reduced = debtLock(scan);
  const errors = [...compare(reduced, proposed, false), ...compare(proposed, base, false)];
  if (errors.length) throw Error(errors.join("\n"));
  return reduced;
}
