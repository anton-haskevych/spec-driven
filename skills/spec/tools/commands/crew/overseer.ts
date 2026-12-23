import { workerHosts } from "./worker-hosts";
import { ownerPending } from "../../crew/decisions";
import { betweenWrites } from "../../workspaces/admission";
import { askCodex, heldWork, readRecordedWork, readRecords } from "../../crew/held-work";
import { describeHolder } from "../../crew/holds";
import type { CodexReading } from "../../crew/worker-facts";
import { existsSync, realpathSync, mkdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { withControl, changed } from "../../crew/controller";
import { transferContext, type SavedCrew } from "./transfer-context";
import { monitorStatus } from "./monitor-status";
import { executionDeps } from "./runtime";
import { parseArgs } from "node:util";
import { hostname } from "node:os";
import { gitAt, runnerName } from "../../core/git";
import type { Result } from "../../core/result";
import { isoTimestamp } from "../../core/schedule";
import { type RunFileStore, runFileStore, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { appMoveRefusal, overseerLine, whoseRun, type App, type OverseerVerdict } from "../../crew/overseer";
import { controllerToken, newRunFile, parseRunFile, transferOwner, type Caps } from "../../crew/run-state";
import { parseLaunchTitle, SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { ownSessionId } from "../../sessions/own";
import { systemSpecBranchStarter, type SpecBranchStarter } from "./spec-branch";

export const CREW_OVERSEER_USAGE = "crew overseer [--spec <spec>]";
export const CREW_START_USAGE = "crew start [--spec <spec> [--ship-alone <group,…>]] [--from <observation> | --replace <observation>] [--workers <n>] [--babysitters <n>]";

export async function crewOverseer(projectDir: string, args: readonly string[], deps: CrewDeps = executionDeps()): Promise<string> {
  const flags = parseFlags(args, {});
  if (!flags) return `usage: ${CREW_OVERSEER_USAGE}`;
  const store = runFileStore(projectDir, deps.runner, flags.spec);
  if (!store.ok) return "crew overseer: " + store.reason;
  const text = store.value.read();
  const verdict = runVerdict(projectDir, deps, text);
  if (!verdict.ok) return "crew overseer: " + verdict.reason;
  const line = overseerLine(verdict.value);
  if (!text) return line;
  const released = parseRunFile(text).handedOff;
  const monitoring = await monitorStatus(projectDir, store.value, text, deps);
  if (store.value.read() !== text) return "crew overseer: run changed during observation";
  if (verdict.value.kind === "own") {
    if (released) return "Overseer: this session handed off control";
    const pending = ownerPending(text) ? "\nPending crew decisions. Run the normal tick to review them." : "";
    return "Controller: " + controllerToken(text) + "\n" + line + pending + "\n" + monitoring;
  }
  const owner = verdict.value.kind === "other" ? verdict.value.id : verdict.value.from;
  const context = await betweenWrites(() => transferContext(projectDir, deps, savedIn(text), owner));
  if (store.value.read() !== text) return "crew overseer: run changed during observation";
  const status = released && (verdict.value.kind !== "other" || !verdict.value.problem || verdict.value.unseen)
    ? "Overseer: " + owner + " handed off control" : line;
  return [context, monitoring, "Observed controller: " + controllerToken(text, owner), status].join("\n");
}

function savedIn(text: string): SavedCrew {
  const { spec, launched, unanswered } = parseRunFile(text);
  return { text, ...(spec !== undefined && { spec }), specs: [...launched.flatMap(({ title }) => parseLaunchTitle(title)?.spec ?? []), ...unanswered.map((asked) => asked.spec)] };
}

export async function crewStart(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerHosts), startSpecBranch: SpecBranchStarter = systemSpecBranchStarter(deps)): Promise<string> {
  const flags = parseFlags(args, { from: { type: "string" }, replace: { type: "string" }, workers: { type: "string" }, babysitters: { type: "string" }, "ship-alone": { type: "string" } });
  const caps = flags ? parseCaps(flags.values) : undefined;
  const shipAlone = flags ? shipAloneGroups(flags) : undefined;
  if (!flags || !caps || !shipAlone) return `usage: ${CREW_START_USAGE}`;
  const { spec } = flags;
  const store = runFileStore(projectDir, deps.runner, spec);
  if (!store.ok) return `crew start: ${store.reason}`;
  const existing = store.value.read();
  return withControl(store.value, existing, changed, async () => {
    const { from, replace } = flags.values;
    if (from !== undefined && replace !== undefined) return "crew start: choose one transfer";
    const own = ownSessionId(deps.env);
    if (!own) return "crew start: cannot identify the calling overseer";
    if (existing !== undefined) return transfer(projectDir, store.value, existing, deps, own, { ...flags.values, spec });
    if (from !== undefined || replace !== undefined) return "crew start: run changed. Observe again.";
    const boardHolds = spec === undefined ? undefined : await boardCrewOn(projectDir, deps, spec);
    if (boardHolds) return boardHolds;
    const runner = runnerName(gitAt(projectDir, deps.runner));
    if (!runner.ok) return `crew start: ${runner.reason}, then start again`;

    // Only a new run may establish the branch layout.
    const branch = spec === undefined ? { ok: true, lines: [] } : await startSpecBranch(projectDir, spec, shipAlone);
    if (!branch.ok) return branch.lines.join("\n");

    const created = newRunFile({ ...(spec ? { spec } : {}), overseer: own, runner: runner.value,
      started: isoTimestamp(deps.now()), caps: { ...settingsCaps(projectDir), ...caps }, ...(own.startsWith("codex-") ? {} : cliVersion(deps)) });
    const text = transferOwner(created, own, deps.machine?.host ?? hostname());
    if (!text) return "crew start: cannot record controller";
    mkdirSync(dirname(store.value.path), { recursive: true });
    if (!changeIfUnchanged(store.value.path, existing, text)) return "crew start: run changed. Check the current controller.";
    const run = parseRunFile(text);
    return [...branch.lines, "Controller: " + controllerToken(text), crewLine("started", run)].join("\n");
  });
}

function crewLine(action: string, run: ReturnType<typeof parseRunFile>) {
  return `Crew: ${action} for ${run.runner} · overseer ${run.overseer} · ${run.caps.workers} workers, ${run.caps.babysitters} babysitters`;
}

async function transfer(root: string, store: RunFileStore, text: string, deps: CrewDeps, own: string, flags: Record<string, string | undefined>) {
  const run = parseRunFile(text);
  const machine = deps.machine?.host ?? hostname();
  if (!run.runner || !run.overseer || run.spec !== flags.spec || (run.controllerMachine && run.controllerMachine !== machine))
    return "crew start: cannot verify the existing run on this machine";
  const sessions = deps.liveSessions();
  if (!sessions.ok) return "crew start: " + sessions.reason;
  const verdict = whoseRun(run.overseer, sessions.value, own, root);
  const effective = verdict.kind === "other" ? verdict.id : run.overseer;
  const observed = flags.replace ?? flags.from;
  if (observed !== undefined && observed !== controllerToken(text, effective))
    return "crew start: controller changed. Observe again.";
  if (verdict.kind === "own") return run.handedOff ? "crew start: this session handed off control"
    : "Controller: " + controllerToken(text) + "\n" + crewLine("already owned", run);
  if (verdict.kind === "other" && verdict.otherApp) {
    const owner = sessions.value.find(s => s.sessionId === verdict.id);
    if (owner && owner.cwd !== root) return `crew start: This crew's ${verdict.otherApp} session works in ${owner.cwd}. Next: take it over from there.`;
    const refusal = await appMoveProblem(store, deps, verdict.otherApp, text, flags.replace !== undefined);
    if (refusal) return "crew start: " + refusal;
  } else if (verdict.kind === "other") {
    if ((verdict.problem && !verdict.unseen) || (!flags.replace && !run.handedOff && !verdict.idle))
      return "crew start: " + overseerLine(verdict).slice("Overseer: ".length);
  }
  if (!observed) return "crew start: observe the current controller before transfer";
  const caller = sessions.value.find(s => s.sessionId === own);
  if (!caller || caller.cwd !== root || caller.status !== "busy" || caller.controllerProblem || caller.parkedJobId)
    return "crew start: active root in the selected checkout required";
  const next = transferOwner(text, own, machine);
  if (!next || !changeIfUnchanged(store.path, text, next)) return "crew start: run changed. Check the current controller.";
  return "Controller: " + controllerToken(next) + "\n" + crewLine("taken over from " + effective, parseRunFile(next));
}

async function appMoveProblem(store: RunFileStore, deps: CrewDeps, from: App, text: string, asked: boolean): Promise<string | undefined> {
  const { repository, records } = projectCrew(store);
  if (typeof records === "string") return records;
  const open = await readRecordedWork(deps, repository, basename(store.path), records);
  return appMoveRefusal({ from, run: parseRunFile(text), open, asked });
}

function projectCrew(store: RunFileStore) {
  const repository = realpathSync.native(dirname(dirname(dirname(store.path))));
  return { repository, records: readRecords(repository) };
}

// Ship-alone is chosen when the spec branch is cut, so it means nothing without --spec.
function shipAloneGroups({ spec, values }: { spec?: string; values: Record<string, string | undefined> }): string[] | undefined {
  const raw = values["ship-alone"];
  if (raw === undefined) return [];
  const groups = raw.split(",").map((group) => group.trim()).filter((group) => group.length > 0);
  return spec === undefined || groups.length === 0 ? undefined : groups;
}

// A new run starts from settings crew:; a run being taken over keeps the caps it has.
function settingsCaps(projectDir: string): Caps {
  const { workers, babysitters } = loadSettings(projectDir).crew;
  return { workers, babysitters };
}

// A board worker that may still run on the spec. One that ended is history and stops nobody.
export async function boardCrewOn(projectDir: string, deps: CrewDeps, spec: string): Promise<string | undefined> {
  const board = runFileStore(projectDir, deps.runner);
  if (!board.ok) return "crew start: " + board.reason;
  if (!existsSync(dirname(board.value.path))) return;
  const { repository, records } = projectCrew(board.value);
  if (typeof records === "string") return "crew start: " + records;
  const holder = (codex: readonly CodexReading[] = []) => heldWork(deps, repository, records, codex).holds
    .find(({ run, target }) => run === "run.md" && target.spec === spec);
  let hold = holder();
  if (hold) hold = holder(await askCodex(deps, repository, records));
  return hold && "crew start: the board crew has " + describeHolder(hold) + " Next: pause the board crew or wait until this worker ends, then start again";
}

function runVerdict(projectDir: string, deps: CrewDeps, text: string | undefined): Result<OverseerVerdict> {
  const recorded = text === undefined ? undefined : parseRunFile(text).overseer;
  if (recorded === undefined) return { ok: true, value: { kind: "own" } };
  const sessions = deps.liveSessions();
  if (!sessions.ok) return { ok: false, reason: `can't read sessions (${sessions.reason}); not taking over` };
  return { ok: true, value: whoseRun(recorded, sessions.value, ownSessionId(deps.env), projectDir) };
}

function cliVersion(deps: CrewDeps): { cli?: string } {
  const version = deps.hosts.claude.version?.();
  return version ? { cli: version } : {};
}

type FlagOptions = Record<string, { type: "string" }>;

function parseFlags(args: readonly string[], options: FlagOptions): { spec?: string; values: Record<string, string | undefined> } | undefined {
  try {
    const { values } = parseArgs({ args: [...args], options: { spec: { type: "string" }, ...options }, strict: true });
    const { spec, ...rest } = values as Record<string, string | undefined>;
    if (spec !== undefined && !SPEC_NAME.test(spec)) return;
    return { ...(spec ? { spec } : {}), values: rest };
  } catch {
    return undefined;
  }
}

function parseCaps(values: Record<string, string | undefined>): Partial<Caps> | undefined {
  const caps: Partial<Caps> = {};
  for (const key of ["workers", "babysitters"] as const) {
    const raw = values[key];
    if (raw === undefined) continue;
    if (!/^\d+$/.test(raw)) return undefined;
    caps[key] = Number(raw);
  }
  return caps;
}
