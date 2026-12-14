import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { writerInstance } from "../core/writer-instance";
import { reservationDocument, reservationOf, type ReservedWorker } from "./reservations-document";

const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function witness(file: string, text: string) {
  const instance = writerInstance(file);
  const key = digest([instance, text]);
  return { instance, key, path: join(dirname(dirname(file)), "crew-rows-" + key + ".json") };
}

// A receipt pins the physical instance that introduced its exact row. A
// sibling CAS can carry that identity forward, never a changed row's identity.
export function reservationInstance(file: string, worker: ReservedWorker) {
  const text = readIfPresent(file);
  if (!text) throw Error("missing reservations");
  const current = witness(file, text);
  const entry = lstatSync(current.path, { throwIfNoEntry: false });
  if (!entry) return current.instance;
  if (!entry.isFile()) throw Error("invalid reservation witness");
  const value = parseJson(readIfPresent(current.path) ?? "");
  if (!isRecord(value) || value.current !== current.key || !isRecord(value.rows)) throw Error("invalid reservation continuity");
  const saved = value.rows[digest(worker)];
  if (saved === undefined) return current.instance;
  if (!Array.isArray(saved) || saved.length !== 4 || saved.some(v => typeof v !== "string")) throw Error("invalid row version");
  return saved;
}

export function carryReservations(file: string, repository: string, before: string | undefined, workers: ReservedWorker[]) {
  if (!before || !workers.length) return;
  const old = reservationDocument(before, repository);
  if (!old) throw Error("invalid prior reservations");
  const retained = workers.filter(row => reservationOf(row).source.runtime === "codex" && old.some(prior => isDeepStrictEqual(prior, row)));
  if (!retained.length) return;
  const previous = witness(file, before).key;
  const rows = Object.fromEntries(retained.map(row => [digest(row), reservationInstance(file, row)]));
  return (text: string) => {
    const current = witness(file, text);
    const evidence = JSON.stringify({ previous, current: current.key, rows });
    return readIfPresent(file) === text && createExclusive(current.path, evidence, crypto.randomUUID())
      && readIfPresent(current.path) === evidence && witness(file, text).key === current.key;
  };
}
