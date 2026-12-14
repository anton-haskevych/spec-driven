import { lstatSync, statSync } from "node:fs";
import { identity } from "../../core/writer-instance";
export { writerInstance } from "../../core/writer-instance";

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
