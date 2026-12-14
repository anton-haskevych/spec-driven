import { hostname } from "node:os";
import { machineDirectory } from "./machine-index";
import { crewHost } from "../runtime/crew-host";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../core/env";
import { readTextIfExists } from "../core/files";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { PlaceFn } from "../launch/place-for-launch";
import { loadAgents, type Agent } from "../sessions/agents";
import { capacityRoster } from "../sessions/capacity-roster";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import type { BackgroundObservation } from "./background-capacity";
import type { Enrollment, MachineIndex } from "./machine-index";

export interface CrewDeps {
  machine?: {
    host: string;
    automatic?: boolean;
    enrollment?: Enrollment;
    directory(repository: string): string;
    observe?(index: MachineIndex, sample: string): Promise<Result<BackgroundObservation>>;
  };
  place?: PlaceFn;
  runner: Runner;
  asyncRunner: AsyncRunner;
  claudeHome: string;
  env: Env;
  now: () => Date;
  liveSessions: () => Result<LiveSession[]>;
  // `claude agents --json --all`: every background session on this machine, in any repo.
  agents: () => Result<Agent[]>;
}

export function systemCrewDeps(): CrewDeps {
  const claudeHome = defaultClaudeHome();
  return {
    machine: { host: hostname(), directory: machineDirectory, automatic: true },
    runner: systemRunner,
    asyncRunner: systemAsyncRunner,
    claudeHome,
    env: process.env,
    now: () => new Date(),
    liveSessions: () => loadLiveSessions(claudeHome, psProcStarts(systemRunner)),
    agents: () => crewHost()?.agents() ?? loadAgents(systemRunner, capacityRoster),
  };
}

export interface RunFileStore {
  projectDir?: string;
  path: string;
  read(): string | undefined;
  write(text: string): void;
}

// One run per crew: `run.md` for the whole board, `run-<spec>.md` for a crew on one spec.
export function runFileStore(projectDir: string, runner: Runner, spec?: string): Result<RunFileStore> {
  const dir = crewDir(projectDir, runner);
  return dir.ok ? { ok: true, value: { ...storeAt(dir.value, runFileName(spec)), projectDir } } : dir;
}

export interface ListedRun {
  spec?: string;
  store: RunFileStore;
}

const SPEC_RUN_FILE = /^run-(.+)\.md$/;

// The whole-board run first, then each spec's in name order.
export function listRunFiles(projectDir: string, runner: Runner): Result<ListedRun[]> {
  const dir = crewDir(projectDir, runner);
  if (!dir.ok) return dir;
  if (!existsSync(dir.value)) return { ok: true, value: [] };
  const names = readdirSync(dir.value).sort();
  const board: ListedRun[] = names.includes("run.md") ? [{ store: storeAt(dir.value, "run.md") }] : [];
  const specs = names.flatMap((name): ListedRun[] => {
    const spec = SPEC_RUN_FILE.exec(name)?.[1];
    return spec ? [{ spec, store: storeAt(dir.value, name) }] : [];
  });
  return { ok: true, value: [...board, ...specs] };
}

export function runFileName(spec: string | undefined): string {
  return spec === undefined ? "run.md" : `run-${spec}.md`;
}

function crewDir(projectDir: string, runner: Runner): Result<string> {
  return stateDir(gitAt(projectDir, runner), "crew");
}

function storeAt(dir: string, name: string): RunFileStore {
  const path = join(dir, name);
  return {
    path,
    read: () => readTextIfExists(path),
    write: (text) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, text);
    },
  };
}
