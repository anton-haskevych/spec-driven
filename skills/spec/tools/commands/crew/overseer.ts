import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { transferContext } from "./transfer-context";
import { crewRuntime } from "./runtime";
import { parseArgs } from "node:util";
import { setFrontmatterLine } from "../../core/frontmatter-patch";
import { gitAt, runnerName } from "../../core/git";
import type { Result } from "../../core/result";
import { isoTimestamp } from "../../core/schedule";
import { runFileStore, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { overseerLine, whoseRun, type OverseerVerdict } from "../../crew/overseer";
import { newRunFile, parseRunFile, withOverseer, withRunner, type Caps } from "../../crew/run-state";
import { parseLaunchTitle } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { ownSessionId } from "../../sessions/own";
import { systemSpecBranchStarter, type SpecBranchStarter } from "./spec-branch";

export const CREW_OVERSEER_USAGE = "crew overseer [--spec <spec>]";
export const CREW_START_USAGE = "crew start [--spec <spec> [--ship-alone <group,…>]] [--workers <n>] [--babysitters <n>]";

export async function crewOverseer(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps()): Promise<string> {
  const flags = parseFlags(args, {});
  if (!flags) return `usage: ${CREW_OVERSEER_USAGE}`;
  const store = runFileStore(projectDir, deps.runner, flags.spec);
  if (!store.ok) return "crew overseer: " + store.reason;
  const text = store.value.read();
  const verdict = runVerdict(projectDir, deps, text);
  if (!verdict.ok) return "crew overseer: " + verdict.reason;
  const line = overseerLine(verdict.value);
  if (!text || verdict.value.kind === "own") return line;
  const owner = verdict.value.kind === "other" ? verdict.value.id : verdict.value.from;
  const context = await transferContext(projectDir, deps, text, owner);
  if (store.value.read() !== text) return "crew overseer: run changed during observation";
  return context + "\n" + line;
}

export async function crewStart(projectDir: string, args: readonly string[], deps: CrewDeps = systemCrewDeps(), startSpecBranch: SpecBranchStarter = systemSpecBranchStarter(deps)): Promise<string> {
  const flags = parseFlags(args, { workers: { type: "string" }, babysitters: { type: "string" }, "ship-alone": { type: "string" } });
  const caps = flags ? parseCaps(flags.values) : undefined;
  const shipAlone = flags ? shipAloneGroups(flags) : undefined;
  if (!flags || !caps || !shipAlone) return `usage: ${CREW_START_USAGE}`;
  const { spec } = flags;
  const store = runFileStore(projectDir, deps.runner, spec);
  if (!store.ok) return `crew start: ${store.reason}`;
  const existing = store.value.read();
  const boardHolds = spec === undefined ? undefined : boardCrewOn(projectDir, deps, spec);
  if (boardHolds) return boardHolds;
  const verdict = runVerdict(projectDir, deps, existing);
  if (!verdict.ok) return `crew start: ${verdict.reason}`;
  if (verdict.value.kind === "other") return `crew start: ${overseerLine(verdict.value).replace("Overseer: ", "")}`;
  const own = ownSessionId(deps.env);
  if (!own) return "crew start: CLAUDE_CODE_SESSION_ID is unset; run it from the overseer session";
  // The crew's one "me" for the whole run: the tick and every launch read it back from run.md.
  const runner = runnerName(gitAt(projectDir, deps.runner));
  if (!runner.ok) return `crew start: ${runner.reason}, then start again`;

  // Turned on before the run file exists, so a refused start leaves nothing behind; a re-run is a takeover.
  const branch = spec === undefined ? { ok: true, lines: [] } : await startSpecBranch(projectDir, spec, shipAlone);
  if (!branch.ok) return branch.lines.join("\n");

  const previous = existing === undefined ? undefined : parseRunFile(existing).runner;
  const text =
    existing === undefined
      ? newRunFile({ ...(spec ? { spec } : {}), overseer: own, runner: runner.value, started: isoTimestamp(deps.now()), caps: { ...settingsCaps(projectDir), ...caps }, ...cliVersion(deps) })
      : merged(withRunner(existing, runner.value), own, caps);
  mkdirSync(dirname(store.value.path), { recursive: true });
  if (!changeIfUnchanged(store.value.path, existing, text)) return "crew start: run changed. Check the current controller.";
  const run = parseRunFile(text);
  const was = previous !== undefined && previous !== runner.value ? ` (was ${previous})` : "";
  return [...branch.lines, `Crew: ${startedHow(verdict.value)} for ${runner.value}${was} · overseer ${own} · ${run.caps.workers} workers, ${run.caps.babysitters} babysitters`].join("\n");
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

// A worker the board crew launched on the spec, live or not: a dead one would be relaunched under both crews.
export function boardCrewOn(projectDir: string, deps: CrewDeps, spec: string): string | undefined {
  const board = runFileStore(projectDir, deps.runner);
  const text = board.ok ? board.value.read() : undefined;
  const held = text === undefined ? [] : parseRunFile(text).launched.filter((entry) => parseLaunchTitle(entry.title)?.spec === spec);
  return held.length === 0 ? undefined : `crew start: the board crew has ${held.map((entry) => `${entry.title} · ${entry.id}`).join(", ")} on ${spec}; pause it first`;
}

function runVerdict(projectDir: string, deps: CrewDeps, text: string | undefined): Result<OverseerVerdict> {
  const recorded = text === undefined ? undefined : parseRunFile(text).overseer;
  if (recorded === undefined) return { ok: true, value: { kind: "own" } };
  const sessions = deps.liveSessions();
  if (!sessions.ok) return { ok: false, reason: `can't read sessions (${sessions.reason}); not taking over` };
  return { ok: true, value: whoseRun(recorded, sessions.value, ownSessionId(deps.env), projectDir) };
}

function merged(text: string, overseer: string, caps: Partial<Caps>): string {
  const lines: Array<[string, string]> = [["state", "running"], ...Object.entries(caps).map(([key, value]): [string, string] => [key, String(value)])];
  return lines.reduce((current, [key, value]) => {
    const patched = setFrontmatterLine(current, key, value);
    return patched.kind === "ok" ? patched.text : current;
  }, withOverseer(text, overseer));
}

function startedHow(verdict: OverseerVerdict): string {
  return verdict.kind === "take-over" ? `taken over from ${verdict.from}` : "started";
}

function cliVersion(deps: CrewDeps): { cli?: string } {
  const version = crewRuntime(deps).version();
  return version ? { cli: version } : {};
}

type FlagOptions = Record<string, { type: "string" }>;

function parseFlags(args: readonly string[], options: FlagOptions): { spec?: string; values: Record<string, string | undefined> } | undefined {
  try {
    const { values } = parseArgs({ args: [...args], options: { spec: { type: "string" }, ...options }, strict: true });
    const { spec, ...rest } = values as Record<string, string | undefined>;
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
