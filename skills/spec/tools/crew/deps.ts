import type { BoardInputs } from "../board/inputs";
import { SPEC_RUN_FILE } from "./run-state";
import { hostname } from "node:os";
import { machineDirectory } from "./machine-index";
import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../core/env";
import { readTextIfExists } from "../core/files";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { OpenUpkeep } from "../sync/keep-current";
import type { PlaceFn } from "../launch/place-for-launch";
import type { WorkerHost, WorkerHosts } from "../runtime/worker-host";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import type { BackgroundObservation } from "./background-capacity";
import type { Enrollment, MachineIndex } from "./machine-index";

export interface CrewDeps {
  pass?: { grant: import("./run-authority").Grant; authorized(text: string): boolean; currentPackage(): boolean };
  afterSelection?(root: string, spec: string | undefined, token: string, expected: string): Promise<string>;
  machine?: {
    host: string;
    automatic?: boolean;
    enrollment?: Enrollment;
    directory(repository: string): string;
    observe?(index: MachineIndex, sample: string): Promise<Result<BackgroundObservation>>;
  };
  place?: PlaceFn;
  observeBoard?(): Promise<Result<BoardInputs>>;
  runner: Runner;
  asyncRunner: AsyncRunner;
  // Keeps the project in step with the remote. Tests put a hub of their own here.
  upkeep?: OpenUpkeep;
  claudeHome: string;
  env: Env;
  now: () => Date;
  liveSessions: () => Result<LiveSession[]>;
  // An entry point supplies both. Which one a worker belongs to comes from its record, never from who asks.
  hosts: WorkerHosts;
  // Claude with another folder than this session's own, for a worker that was started from there.
  claudeAt?(home: string): WorkerHost;
}

export function systemCrewDeps(hosts: WorkerHosts): CrewDeps {
  const claudeHome = defaultClaudeHome();
  return {
    hosts,
    machine: { host: hostname(), directory: machineDirectory, automatic: true },
    runner: systemRunner,
    asyncRunner: systemAsyncRunner,
    claudeHome,
    env: process.env,
    now: () => new Date(),
    liveSessions: () => loadLiveSessions(claudeHome, psProcStarts(systemRunner)),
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
    read: () => {
      const folder = lstatSync(dir, { throwIfNoEntry: false });
      const file = lstatSync(path, { throwIfNoEntry: false });
      if ((folder && !folder.isDirectory()) || (file && !file.isFile())) throw Error("Unsafe crew run path");
      return readTextIfExists(path);
    },
    write: (text) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path, text);
    },
  };
}
