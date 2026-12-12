import { lstatSync, statSync, type BigIntStats } from "node:fs";

function identity(entry: BigIntStats) {
  return [entry.dev, entry.ino, entry.birthtimeNs, entry.ctimeNs].map(String);
}

export function writerInstance(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile()) throw Error("invalid writer state file");
  return identity(file);
}

// The configured daemon can advertise a stable link to its per-user Unix socket.
// Preserve both identities across selection, approval and any peer recheck.
export function socketInstance(path: string) {
  const entry = lstatSync(path, { bigint: true });
  if (entry.isSocket()) return identity(entry);
  if (!entry.isSymbolicLink()) throw Error("invalid daemon endpoint");
  const target = statSync(path, { bigint: true });
  if (!target.isSocket()) throw Error("invalid daemon target");
  return [...identity(entry), ...identity(target)];
}
