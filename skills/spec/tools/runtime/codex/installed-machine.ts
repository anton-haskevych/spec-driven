import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { gitAt, stateDirIn } from "../../core/git";
import { machineDirectory, machineIndex, retireMachineMember, unavailable, type MachineIndex } from "../../crew/machine-index";
import { participant, participants } from "../../crew/machine-participants";
import { validateCapacitySources, type CapacityScope } from "../../crew/worker-authority";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { SESSIONS_FOLDER } from "../../sessions/session-doc";
import { RECORD_REF } from "../../record/layout";
import { unchangedWriterOrigin, writerJobRefusal } from "../writer-state";
import { controllerRecord } from "./crew-controller-record";
import { phaseDocDone, readWritablePlan } from "../../plan/state-source";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSource, sessionKey } from "../identity";
import { readSessionSnapshot, type SessionReader } from "../read-sessions";
import type { InstalledMachine } from "./crew-registry";
import { controllerProject, validNative } from "./crew-registry-read";
import { singleRun } from "./crew-worker-read";
import { priorDispatchesClosed } from "./joined-close";
import { readCensus, type Census, type Trial } from "./machine-census";
import { inventory, outsideWork, trialRecord } from "./machine-inventory";
import { workerHelper } from "./worker-helper";
import { checkEntryBoard, readEntry } from "./managed-entry-intent";

interface Input extends Trial {
  reader: SessionReader;
  delegation?: InstalledMachine["delegation"];
}

function beforeRegistration(input: Input) {
  const record = trialRecord(input);
  const { cwd, runner, native: { common } } = input;
  const state = stateDirIn(common);
  const local = participant(common);
  const files = lstatSync(state, { throwIfNoEntry: false }) ? readdirSync(state) : [];
  if (record?.tip.kind !== "at" || record.paths().some(path => path.startsWith(SESSIONS_FOLDER))
    || !unchangedWriterOrigin(gitAt(cwd, runner), [record.tip.sha + "\t" + RECORD_REF])
    || !local || local.workers.length || local.claims.length || local.launches.length
    || !checkEntryBoard(gitAt(cwd, runner), input.spec, record).ok
    || writerJobRefusal(state, "rollback") || files.some(name =>
      (name.startsWith("crew-") && name !== "crew-machine.json") || name.endsWith(".pending"))) return;
  return record.tip.sha;
}

function membership(directory: string, input: Input, census: Census) {
  const { native: { common, holder: { host: machine } } } = input;
  const baseline = census.prior === "initial" ? undefined : census.prior;
  const repositories = [...(baseline?.repositories ?? []), common].sort();
  const scope = { machine, repositories, configured: [LOCAL_CODEX] };
  const ticket = join(directory, "crew-installation-" + input.generation + ".json");
  const previous = () => census.current() && isDeepStrictEqual(machineIndex(directory), baseline)
    && readEntry(ticket) === undefined && readEntry(stateDirIn(common, "crew-machine.json")) === undefined;
  const receipt = (tip: string, { epoch, revision }: Pick<MachineIndex, "epoch" | "revision">) =>
    JSON.stringify({ digest: census.digest, owner: input.native.own, tip, epoch, revision });
  const initialTip = (index: MachineIndex) => {
    const text = readEntry(ticket);
    const row = text && parseJson(text);
    if (isRecord(row) && typeof row.tip === "string" && text === receipt(row.tip, index)) return row.tip;
  };
  const enrolled = (index?: MachineIndex) => !!index && index.machine === machine && index.directory === directory
    && (!baseline || index.epoch === baseline.epoch) && isDeepStrictEqual(index.configured, scope.configured)
    && isDeepStrictEqual(index.repositories, repositories) && !!initialTip(index) && census.current();
  const current = () => {
    try { return enrolled(machineIndex(directory)); } catch { return false; }
  };
  const verify = (expected: CapacityScope, binding?: Pick<MachineIndex, "epoch" | "revision">) => {
    const tip = beforeRegistration(input);
    if (!isDeepStrictEqual(scope, expected) || !previous() || !participants(scope) || !inventory(input, scope)
      || !tip || !binding || !census.current() || !createExclusive(ticket, receipt(tip, binding), crypto.randomUUID())) return;
    return "reconciled" as const;
  };
  return { scope, previous, current, verify, initialTip };
}

function observation(input: Input, census: Census, group: ReturnType<typeof membership>) {
  const { cwd, native, reader } = input;
  const observe = async (sample: string, scope?: CapacityScope) => {
    const expected = scope ?? group.scope;
    const registered = group.current();
    if ((!registered && !group.previous()) || !isDeepStrictEqual(expected.repositories, group.scope.repositories)
      || !isDeepStrictEqual(expected.configured, group.scope.configured)) throw Error(unavailable.reason);
    const repositories = inventory(input, expected);
    if (!repositories || !participants(expected) || (!registered && !beforeRegistration(input))) throw Error(unavailable.reason);
    const read = await readSessionSnapshot([reader], new Date().toISOString());
    if (!read.ok) throw Error(unavailable.reason);
    const live = { snapshot: read.value, startDirs: new Map(), claudeProcesses: new Map() };
    const outside = outsideWork(census, read.value.sessions);
    if (!outside || (!registered && read.value.sessions.some(row =>
      row.ref.id !== native.own.id && !workerHelper(row, native.own, cwd) && !outside.recognized.has(sessionKey(row.ref))
      && !repositories.some(repo => repo.jobs.some(ref => sessionKey(ref) === sessionKey(row.ref)))))
      || !validNative(live, native.own, cwd, LOCAL_CODEX)
      || !validateCapacitySources(expected, { sample, machine: expected.machine, complete: true, repositories },
        read.value.coverage, read.value.sessions.map(s => s.ref.source))
      || !isDeepStrictEqual(repositories, inventory(input, expected))
      || !(registered ? group.current() : group.previous())) throw Error(unavailable.reason);
    return { sample, machine: expected.machine, complete: true, repositories, live, outside };
  };
  return { observe, initialTip: group.initialTip, current: async () => group.current() || group.previous(), exclusive: group.current };
}

async function retire(input: Input, census: Census, directory: string, port: ReturnType<typeof observation>,
  guard: NonNullable<InstalledMachine["trial"]>["retirement"]) {
  const { native: { common }, cwd, runner, spec } = input;
  try {
    const index = machineIndex(directory);
    if (!index || !guard || !port.exclusive()) return false;
    return await retireMachineMember(index, census.prior, common, async commit => {
      const result = await withWorkspaceLease(cwd, runner, async verify => {
        if (!await guard.current() || !verify().ok) return unavailable;
        const { live, outside } = await port.observe(crypto.randomUUID(), index);
        if (live.snapshot.sessions.some(row => row.ref.id !== input.native.own.id && !outside.recognized.has(sessionKey(row.ref)))) return unavailable;
        const tip = beforeRegistration(input);
        if (tip) return tip === port.initialTip(index) && guard.verified(false) && verify().ok && port.exclusive() && commit()
          ? verify() : unavailable;
        const record = trialRecord(input);
        const plan = record && readWritablePlan(record, spec);
        const local = participant(common);
        const main = controllerProject(cwd, input.native, runner);
        if (!main?.main.branch || !record || record.tip.kind !== "at"
          || !controllerRecord(record, spec, input.native, { path: cwd, branch: main.main.branch })?.version
          || !unchangedWriterOrigin(gitAt(cwd, runner), [record.tip.sha + "\t" + RECORD_REF])
          || !checkEntryBoard(gitAt(cwd, runner), spec, record).ok
          || !plan?.phases.length || !plan.phases.every(phaseDocDone) || !local || local.workers.length || local.claims.length
          || local.launches.length || !singleRun(cwd, runner, spec) || !priorDispatchesClosed(common)
          || !guard.verified(true) || !port.exclusive() || !verify().ok) return unavailable;
        if (guard.finish) {
          const baseline = port.initialTip(index);
          const valid = () => {
            const group = participants(index);
            return !!group && !group.workers.get(common)?.length && !group.claims.length && !group.launches.size
              && guard.verified(true) && port.exclusive() && verify().ok;
          };
          if (!baseline || !await guard.finish(baseline, record, valid)) return unavailable;
        }
        if (!port.exclusive() || !verify().ok || !commit()) return unavailable;
        return verify();
      });
      return result.ok;
    });
  } catch { return false; }
}

export function installedMachine(input: Input, directory = machineDirectory()): InstalledMachine | undefined {
  try {
    const { native, reader, cwd, runner, delegation } = input;
    if (!sameSource(reader.source, LOCAL_CODEX) || !sameSource(native.own.source, LOCAL_CODEX)) return;
    const census = readCensus(directory, input);
    if (!census) return;
    const group = membership(directory, input, census);
    if (!group.current() && !group.previous()) return;
    const port = observation(input, census, group);
    const trial: NonNullable<InstalledMachine["trial"]> = {
      spec: input.spec, generation: input.generation, preview: () => port.observe(crypto.randomUUID()),
    };
    return { directory, native, cwd, runner, delegation, observation: port, trial,
      enrollment: { scope: group.scope, verify: group.verify },
      retire: () => retire(input, census, directory, port, trial.retirement) };
  } catch { return; }
}
