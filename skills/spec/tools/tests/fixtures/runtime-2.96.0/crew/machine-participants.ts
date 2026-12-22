import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { readClaimDocuments } from "../../../../claims/read-documents";
import { stateDirIn } from "../../../../core/git";
import { sectionLines } from "../../../../core/markdown-sections";
import { checkoutPath } from "../../../../launch/request";
import { parseLaunchTitle } from "../../../../launch/title";
import { sameSource } from "../../../../runtime/identity";
import { CLAUDE_CODE_SOURCE } from "../../../../sessions/own";
import { sameHost } from "../../../../sessions/session-doc";
import { reservationDocument, reservationOf, type ReservedWorker } from "./reservations-document";
import { SPEC_RUN_FILE, parseRunFile, type LaunchedEntry } from "./run-state";
import type { CapacityScope } from "../../../../crew/worker-authority";

export type RecordedLaunch = LaunchedEntry & { repository: string; run: string };

function files(path: string, kind: "records" | "claims" | "crew" | "recovery" = "records") {
  if (!lstatSync(path, { throwIfNoEntry: false })) return [];
  if (realpathSync.native(path) !== path || !lstatSync(path).isDirectory()) throw Error("unsafe crew directory");
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    if (entry.isSymbolicLink()) throw Error("unsafe crew link");
    if (kind === "recovery" && entry.name === "briefs" && entry.isDirectory()) return [];
    if (kind === "crew" && entry.name !== "reservations.json" && entry.name !== "run.md" && !SPEC_RUN_FILE.test(entry.name)) return [];
    if (kind === "claims" && entry.isDirectory() && entry.name.endsWith(".json.lock")) return [entry.name];
    if (!entry.isFile()) throw Error("unverified crew state");
    return [entry.name];
  });
}

function launched(path: string, repository: string) {
  const text = readFileSync(path, "utf8");
  const { spec, launched, runner, state } = parseRunFile(text);
  const run = spec ? "run-" + spec + ".md" : "run.md";
  const inactive = !spec && state === "stood-down" && launched.length === 0;
  if (!path.endsWith("/" + run) || (!runner && !inactive) || !state || text.split("\n").filter(line => line.trim() === "## Launched").length !== 1
    || launched.length !== sectionLines(text, "Launched").length) throw Error("unverified run");
  return launched.map(entry => {
    const target = parseLaunchTitle(entry.title);
    if (!target || (spec && target.spec !== spec) || (target.sub !== "execute" && target.sub !== "babysit"))
      throw Error("unverified launch");
    return { ...entry, repository, run };
  });
}

export function readReservations(common: string) {
  if (!checkoutPath(common) || realpathSync.native(common) !== common || !lstatSync(common).isDirectory()) return;
  for (const dir of [stateDirIn(common), stateDirIn(common, "crew")]) {
    const folder = lstatSync(dir, { throwIfNoEntry: false });
    if (!folder) return [];
    if (!folder.isDirectory() || realpathSync.native(dir) !== dir) return;
  }
  const path = stateDirIn(common, "crew", "reservations.json");
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return [];
  if (file.isFile()) return reservationDocument(readFileSync(path, "utf8"), common);
}

function claimInventory(dir: string, claimLock?: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) Bun.sleepSync(2 ** (attempt - 1));
    const names = files(dir, "claims").filter(name => !name.endsWith(".json.lock") || join(dir, name) !== claimLock);
    if (names.some(name => /\.json\.(lock|tmp-[a-f0-9-]{36})$/.test(name))) continue;
    if (names.some(name => !name.endsWith(".json"))) return;
    const claims = readClaimDocuments(dir, CLAUDE_CODE_SOURCE);
    if (!claims.ok) return;
    const sorted = names.sort();
    if (claims.value.length === sorted.length && claims.value.every(({ claim }, i) =>
      sorted[i] === claim.spec + "#" + claim.phase + ".json")) return claims.value;
  }
}

export function participant(common: string, strict = true, claimLock?: string) {
  if (!checkoutPath(common) || realpathSync.native(common) !== common || !lstatSync(common).isDirectory()) return;
  const state = stateDirIn(common);
  const folder = lstatSync(state, { throwIfNoEntry: false });
  if (folder && !folder.isDirectory()) return;
  const dir = join(state, "crew");
  const names = files(dir, strict ? "recovery" : "crew");
  const runs = names.filter(n => n !== "reservations.json");
  if (strict && runs.some(name => name !== "run.md" && !SPEC_RUN_FILE.test(name))) return;
  if (strict && ["outbox", "interactive"].some(folder => files(join(state, folder)).length)) return;
  const claims = claimInventory(join(state, "claims"), claimLock);
  if (!claims) return;
  const launches = runs.flatMap(name => launched(join(dir, name), common));
  const workers = readReservations(common);
  if (workers) return { workers, launches, claims };
}

export function participants(scope: CapacityScope, strict: boolean | "ordinary" = true) {
  const workers = new Map<string, ReservedWorker[]>();
  const launches = new Map<string, RecordedLaunch>();
  const claims = [];
  for (const repository of scope.repositories) {
    const record = participant(repository, strict === true);
    if (!record) return;
    if (strict !== "ordinary" && record.claims.some(({ claim }) => !scope.configured.some(s => sameSource(s, claim.ref.source)))) return;
    claims.push(...record.claims.map(row => ({ ...row, repository })));
    for (const entry of record.launches) {
      if (strict === "ordinary") {
        launches.set(JSON.stringify([repository, entry.run, launches.size]), entry);
        continue;
      }
      const native = record.workers.find(row => "handle" in row && "codex-" + row.handle.session.id === entry.id);
      const source = native ? reservationOf(native).source : CLAUDE_CODE_SOURCE;
      if (launches.has(entry.id) || !scope.configured.some(s => sameSource(s, source))) return;
      launches.set(entry.id, entry);
    }
    for (const worker of record.workers) {
      const r = reservationOf(worker);
      if (!sameHost(scope.machine, r.machine) || !scope.configured.some(s => sameSource(s, r.source))) return;
    }
    workers.set(repository, record.workers);
  }
  return { workers, launches, claims };
}
