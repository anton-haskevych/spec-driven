import { existsSync } from "node:fs";
import { readClaimDocuments } from "../claims/read-documents";
import { stateDirIn, gitAt } from "../core/git";
import { sectionLines } from "../core/markdown-sections";
import { join } from "node:path";
import { specRoots } from "../core/spec-folders";
import { readInFlight } from "../core/in-flight";
import { diskReader, loadSpecStateFromFiles } from "../core/spec-state";
import { hasBoardBanner } from "../plan/banner";
import { readTextIfExists } from "../core/files";
import type { Runner } from "../core/run";
import { parseLaunchTitle } from "../launch/title";
import { listOutbox, outboxDir } from "../record/outbox";
import { isPlainObject } from "../record/document";
import type { WatchedWorker } from "./watched-workers";
import { crewId } from "../runtime/crew-host";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { readReservations } from "./machine-participants";
import { receiptId, workerTitle, reservationOf } from "./reservations-document";
import type { RunFile } from "./run-state";
import type { WorkerRun } from "./worker-authority";
import { digest } from "../core/digest";
import { type Facts } from "./wait-state";

export function watchedSpecs(run: RunFile) {
  return new Set(run.spec ? [run.spec] : run.launched.flatMap(e => parseLaunchTitle(e.title)?.spec ?? []));
}

export interface Project {
  run: RunFile;
  identity: Pick<WorkerRun, "repository" | "generation" | "run">;
  specs: Set<string>;
  runner: Runner;
}

export function localFacts(project: Project, workers: readonly WatchedWorker[], text: string, evaluated?: readonly import("../claims/store").Claim[]): Facts {
  const { specs, identity: { repository } } = project;
  const facts: Facts = new Map();
  for (const claim of evaluated ?? currentClaims(repository)) {
    if (specs.has(claim.spec)) facts.set(claim.spec + " " + claim.phase + " local ownership", digest([claim.sessionId, claim.workspace, claim.claimedAt]));
  }
  for (const entry of listOutbox(outboxDir(repository))) {
    const name = isPlainObject(entry.args) && entry.args.spec;
    if (typeof name === "string" && !specs.has(name)) continue;
    facts.set("pending change #" + entry.n, digest([entry.command, entry.args, entry.refused, entry.blocked]));
  }
  for (const key of ["Questions", "Pending final PR", "Continue phase", "Closing worker"]) {
    const lines = sectionLines(text, key);
    if (lines.length) facts.set(key, digest(lines));
  }
  const rows = readReservations(repository);
  if (!rows) throw Error("cannot verify reservations");
  for (const row of rows) {
    const { run, generation, launchKey, target, cwd } = reservationOf(row);
    if (!specs.has(target.spec)) continue;
    const id = receiptId(row);
    const entry = project.run.launched.find(e => e.id === id && e.title === workerTitle(target));
    const bound = run === project.identity.run && generation === project.identity.generation && entry;
    const key = bound ? entry.id + " assignment" : workerTitle(target) + " reservation";
    facts.set(key, digest([run, generation, launchKey, row.state, id, cwd, "handle" in row && row.handle.turn]));
  }
  for (const entry of project.run.launched) {
    const worker = workers.find(({ id }) => id === entry.id);
    const spec = parseLaunchTitle(entry.title)?.spec;
    if (!worker?.cwd || !spec || !existsSync(worker.cwd)) continue;
    fileFacts(facts, worker.cwd, spec, entry.id);
    if (worker.liveness.kind === "ended") checkoutFacts(facts, entry.id, worker.cwd, project.runner);
  }
  return facts;
}

function currentClaims(repository: string) {
  const claims = readClaimDocuments(stateDirIn(repository, "claims"), CLAUDE_CODE_SOURCE);
  if (!claims.ok) throw Error(claims.reason);
  return claims.value.map(({ claim }) => ({ ...claim, sessionId: crewId(claim.ref) }));
}

function fileFacts(facts: Facts, cwd: string, name: string, id: string) {
  for (const root of specRoots(cwd)) {
    const folder = { name, dir: join(cwd, root, name) };
    if (!existsSync(join(folder.dir, "CLAUDE.md"))) continue;
    const joined = hasBoardBanner(readTextIfExists(join(folder.dir, "progress.md")) ?? "");
    const state = joined ? undefined : loadSpecStateFromFiles(folder);
    const notes = state?.inFlight ?? readInFlight(diskReader(folder.dir), []);
    for (const note of notes) facts.set(id + " " + note.file, digest(note.text));
    if (state) for (const phase of state.phases) {
      if (phase.done || phase.deployed) facts.set(id + " phase " + phase.id + " complete", digest(phase.deployed));
    }
  }
}

function checkoutFacts(facts: Facts, id: string, cwd: string, runner: Runner) {
  const git = gitAt(cwd, runner);
  const status = git.out(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=normal"]);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!status.ok || !head.ok) throw Error("cannot check handoff for " + id);
  facts.set(id + " checkout", digest([head.value, status.value]));
}
