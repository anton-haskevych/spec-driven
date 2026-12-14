import { lstatSync, type BigIntStats } from "node:fs";

export function identity(entry: BigIntStats) {
  return [entry.dev, entry.ino, entry.birthtimeNs, entry.ctimeNs].map(String);
}

export function writerInstance(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile()) throw Error("invalid writer state file");
  return identity(file);
}
