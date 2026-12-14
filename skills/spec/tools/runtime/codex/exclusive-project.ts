import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { matchingMirror } from "../../claims/managed-owner";
import { claimFile } from "../../claims/store";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { participant } from "../../crew/machine-participants";
import { reservationDocument, reservationOf, type ReservedWorker } from "../../crew/reservations-document";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot } from "../../record/view";
import { readSessionDoc, sessionDocPath, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { sameSession, sameSource } from "../identity";
import type { RuntimeSession } from "../sessions";
import { GENERATION } from "../writer-contract";
import { unchangedWriterOrigin } from "../writer-state";
import type { CapacityObservation } from "./crew-registry-capacity";
import type { CandidateAssets } from "./candidate";
import { availableController } from "./crew-controller-record";
import { controllerProject } from "./crew-registry-read";
import type { JoinedCrewPorts } from "./joined-crew";
import { readEntry } from "./managed-entry-intent";
import { connectPickup } from "./pickup-native";
import { scanLoaded } from "./scan";
import { workerHelper } from "./worker-helper";
import { writerInstance } from "./writer-instance";
import { originWriters } from "./writer-project";

type Machine = JoinedCrewPorts["machine"];
type Project = NonNullable<ReturnType<typeof controllerProject>>;
interface Trial {
  machine: Machine;
  project: Project;
  spec: string;
  tip: string;
  candidate: CandidateAssets;
  generation: string;
  assignment?: WorkerHandle;
}

function quiet(common: string, worker?: ReservedWorker) {
  const state = stateDirIn(common);
  const entries = (path: string) => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw Error("unverified project directory");
    return stat ? readdirSync(path) : [];
  };
  if (entries(state).some(n => n.startsWith("native-claim-") || n.startsWith("workspace.legacy-"))) return false;
  if (["outbox", "interactive", "page", "prune"].some(dir => entries(join(state, dir)).length)) return false;
  const claims = join(state, "claims");
  const target = worker && reservationOf(worker).target;
  const file = target && claimFile(claims, target.spec, target.id);
  return entries(claims).every(n => file && (join(claims, n) === file || join(claims, n) === file + ".lock"));
}

function disposable(machine: Machine, project: Project) {
  const { cwd, runner, native: { common } } = machine;
  const parent = dirname(cwd);
  const info = lstatSync(parent);
  const origin = project.originUrl;
  if (process.env.GIT_ALLOW_PROTOCOL !== "file" || info.uid !== process.getuid?.() || (info.mode & 0o077)
    || ![tmpdir(), "/tmp"].some(p => realpathSync.native(p) === dirname(parent))
    || common !== join(cwd, ".git") || ![origin, ...project.trees].every(p =>
      dirname(p) === parent && realpathSync.native(p) === p)) return false;
  const names = gitAt(cwd, runner).out(["remote"]);
  const bare = gitAt(origin, runner).out(["rev-parse", "--is-bare-repository", "--absolute-git-dir"]);
  return names.ok && names.value === "origin" && bare.ok && bare.value === "true\n" + origin;
}

function assignmentLock(trial: Trial) {
  const { assignment, machine } = trial;
  if (!assignment) return;
  const { spec, id } = assignment.reservation.target;
  return claimFile(stateDirIn(machine.native.common, "claims"), spec, id) + ".lock";
}

function jobs(trial: Trial) {
  const { machine, project, spec, candidate, assignment } = trial;
  const { common, holder } = machine.native;
  const local = participant(common, true, assignmentLock(trial));
  if (!local || local.launches.length || local.workers.length > 1 || !quiet(common, local.workers[0])) return;
  if (assignment && !isDeepStrictEqual(local.workers, [{ state: "owned", handle: assignment }])) return;
  for (const row of local.workers) {
    const r = reservationOf(row);
    if (!sameSource(r.source, LOCAL_CODEX) || r.target.kind !== "execute" || r.target.spec !== spec
      || r.repository !== common || r.user !== holder.user || r.machine !== holder.host
      || !project.trees.slice(1).includes(r.cwd) || r.revision !== candidate.revision) return;
  }
  return local;
}

function agrees(trial: Trial, observation: CapacityObservation) {
  const { repositories, live } = observation;
  const local = repositories.find(r => r.repository === trial.machine.native.common);
  if (!local || ![...local.claims, ...local.registrations, ...local.jobs.map(j => j.source), ...local.launches.map(j => j.source)]
    .every(s => sameSource(s, LOCAL_CODEX))) return false;
  const inside = (cwd: string) => {
    const path = realpathSync.native(cwd);
    return trial.project.trees.some(root => path === root || path.startsWith(root + sep));
  };
  return ![...live.startDirs.values()].some(inside)
    && !live.snapshot.sessions.some(s => !sameSource(s.ref.source, LOCAL_CODEX) && inside(s.cwd));
}

function inventory(trial: Trial, initial: boolean) {
  const { machine, spec, tip } = trial;
  if (initial) {
    const dir = stateDirIn(machine.native.common);
    if (lstatSync(dir, { throwIfNoEntry: false }) && readdirSync(dir).some(name =>
      /^(crew-request-|crew-confirm-|crew-released-|writer-floor\.json\.)/.test(name))) return;
  }
  const { cwd, runner, native } = machine;
  const local = jobs(trial);
  if (!local) return;
  const row = local.workers[0];
  const handle = row && "handle" in row ? row.handle : undefined;
  const git = gitAt(cwd, runner);
  const remote = originWriters(git, []);
  if (!remote.ok || remote.remoteDocuments.length > 1 || local.claims.length > 1) return;
  const claim = local.claims[0];
  const published = remote.remoteDocuments[0];
  if (claim && published && !matchingMirror(claim, published, native.holder)) return;
  if (!!claim !== !!published) {
    // The claim store writes origin first and re-observes before changing the mirror.
    const lock = assignmentLock(trial);
    if (!lock || !lstatSync(lock, { throwIfNoEntry: false })?.isFile()) return;
  }
  for (const doc of [claim, published?.document]) {
    if (!doc) continue;
    if (!handle || !sameSession(doc.claim.ref, handle.session) || doc.claim.spec !== spec
      || doc.claim.phase !== handle.reservation.target.id || doc.claim.workspace !== handle.reservation.cwd
      || !isDeepStrictEqual(doc.record.holder, native.holder)) return;
  }
  const head = remote.expected.find(line => line.endsWith("\t" + RECORD_REF))?.split("\t")[0];
  const port = gitRecordPort(git);
  if (!head || !port || (initial && (head !== tip || row || claim))) return;
  const record = readRecordSnapshot(port, head);
  if (!record.ok || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", tip, head]).ok) return;
  const allowed = initial ? [] : [sessionDocPath(native.own), ...(handle ? [sessionDocPath(handle.session)] : [])];
  for (const path of record.value.paths().filter(p => p.startsWith(SESSIONS_FOLDER))) {
    const doc = readSessionDoc(record.value.doc(path)).doc;
    if (!allowed.includes(path) || !doc || doc.spec !== spec || doc.host !== native.holder.host || doc.who !== native.holder.user
      || doc.mode !== (sameSession(doc.ref, native.own) ? "overseer" : "execute")) return;
  }
  if ((initial && !availableController(record.value, spec, native)) || !unchangedWriterOrigin(git, remote.expected)) return;
  return local;
}

function occupied(trial: Trial, sessions: readonly RuntimeSession[], worker?: ReservedWorker) {
  const { machine: { native: { own }, cwd }, project } = trial;
  const self = sessions.find(s => sameSession(s.ref, own));
  if (!self || self.cwd !== cwd || self.status !== "busy" || self.parent || self.continuation || self.attention) return true;
  const r = worker && reservationOf(worker);
  const assigned = worker && ("handle" in worker ? worker.handle.session : worker.session);
  const roots = sessions.filter(s => {
    if (s === self || workerHelper(s, own, cwd)) return false;
    const path = realpathSync.native(s.cwd);
    if (!project.trees.some(root => path === root || path.startsWith(root + sep))) return false;
    return !(assigned && r && workerHelper(s, assigned, r.cwd));
  });
  const live = roots[0];
  if (!live) return worker?.state === "owned";
  return roots.length !== 1 || !r || live.cwd !== r.cwd || !!live.parent || !!live.continuation || live.status === "shell"
    || (assigned ? !sameSession(live.ref, assigned) : worker?.state !== "outcome-unknown" || live.status !== "idle" || !!live.name);
}

function scoped(trial: Trial, files: string[]) {
  const { machine, spec, project, generation, candidate } = trial;
  const { common, own } = machine.native;
  const provision = files.map(writerInstance);
  const current = () => {
    if (process.env.GIT_ALLOW_PROTOCOL !== "file" || !isDeepStrictEqual(provision, files.map(writerInstance))) return false;
    const text = readEntry(stateDirIn(common, "crew", "reservations.json"));
    const rows = text === undefined ? [] : reservationDocument(text, common);
    return !!rows && rows.length <= 1 && quiet(common, rows[0]);
  };
  const installations: [{ source: typeof LOCAL_CODEX; candidate: CandidateAssets }] = [{ source: LOCAL_CODEX, candidate }];
  const scope = { common, spec, generation, provision, originKey: project.origin, controller: own, installations };
  async function scan(endpoint: string, initial: boolean) {
    if (!current()) return;
    const live = inventory(trial, initial);
    if (!live) return;
    const connected = await connectPickup(endpoint);
    if (!connected.ok) return;
    try {
      const { snapshot } = await scanLoaded(connected.value, LOCAL_CODEX, new Date().toISOString());
      if (snapshot.coverage[0]?.state !== "complete" || occupied(trial, snapshot.sessions, live.workers[0])
        || !current() || !isDeepStrictEqual(live, jobs(trial))) return;
      return snapshot;
    } finally { connected.value.close(); }
  }
  return { scope, current, scan, assignment: trial.assignment, initial: () => current() && !!inventory(trial, true),
    agrees: (observation: CapacityObservation) => agrees(trial, observation) };
}

export type ExclusiveProject = ReturnType<typeof scoped>;

export function projectWriters(ports: JoinedCrewPorts, candidate: CandidateAssets, spec: string | null, assignment?: WorkerHandle) {
  const { machine, board } = ports;
  const { cwd, runner, native } = machine;
  const project = controllerProject(cwd, native, runner);
  if (!project) return;
  const saved = readEntry(stateDirIn(native.common, "writer-floor.json"));
  const floor = parseJson(saved ?? "");
  const file = join(project.originUrl, "spec-driven-writers.json");
  const text = readEntry(file);
  if (text === undefined) return isRecord(floor) && floor.schemaVersion === 1 ? "paired" : undefined;
  if (candidate.root !== realpathSync.native(join(import.meta.dir, "../../../../.."))
    || (saved !== undefined && (!isRecord(floor) || floor.schemaVersion !== 2))
    || ports.writer || !spec || !disposable(machine, project) || !sameSource(native.own.source, LOCAL_CODEX)
    || board.readers.length !== 1 || !sameSource(board.readers[0]!.source, LOCAL_CODEX)) return;
  const marker = join(project.originUrl, "spec-driven-worker-trial");
  const generation = readEntry(marker);
  const data = parseJson(text);
  if (!generation || !GENERATION.test(generation) || !isRecord(data) || typeof data.tip !== "string" || !fullCommit(data.tip)
    || !isDeepStrictEqual(data, { generation, common: native.common, spec, tip: data.tip, candidate, sources: [LOCAL_CODEX] })) return;
  if ((ports.writerGeneration !== undefined && ports.writerGeneration !== generation)
    || (ports.shutdown && ports.shutdown.writerGeneration !== generation)) return;
  const trial = { machine, project, generation, spec, tip: data.tip, candidate };
  const files = [marker, file, join(native.common, "config"), join(project.originUrl, "config")];
  const selected = scoped({ ...trial, assignment }, files);
  if (!selected.current() || readEntry(file) !== text || readEntry(marker) !== generation || !inventory(trial, !floor)) return;
  return selected;
}
