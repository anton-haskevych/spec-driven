import type { BoardInputs } from "../board/inputs";
import { SPEC_RUN_FILE } from "./run-state";
import { hostname } from "node:os";
import { machineDirectory } from "./machine-index";
import { crewHost, sessionHost } from "../runtime/crew-host";
import { existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Env } from "../core/env";
import { readTextIfExists } from "../core/files";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { PlaceFn } from "../launch/place-for-launch";
import { loadAgents, type Agent } from "../sessions/agents";
import { ordinaryRoster } from "../sessions/capacity-roster";
import type { WorkerReaders } from "../runtime/worker-readings";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import type { BackgroundObservation } from "./background-capacity";
import type { Enrollment, MachineIndex } from "./machine-index";

export interface CrewDeps {
  pass?: { grant: import("./run-authority").Grant; authorized(text: string): boolean; currentPackage(): boolean };
  scheduledRuntime?: import("../runtime/crew-host").CrewRuntime;
  afterSelection?(root: string, spec: string | undefined, token: string, expected: string): Promise<string>;
  machine?: {
    host: string;
    automatic?: boolean;
    inventory?(home?: string): Result<Agent[]>;
    enrollment?: Enrollment;
    directory(repository: string): string;
    observe?(index: MachineIndex, sample: string): Promise<Result<BackgroundObservation>>;
  };
  place?: PlaceFn;
  observeBoard?(): Promise<Result<BoardInputs>>;
  runner: Runner;
  asyncRunner: AsyncRunner;
  claudeHome: string;
  env: Env;
  now: () => Date;
  liveSessions: () => Result<LiveSession[]>;
  // Evidence about every worker, for livenessOf. An entry point supplies both hosts' readers.
  workers: WorkerReaders;
  // `claude agents --json --all`: every background session on this machine, in any repo.
  agents: () => Result<Agent[]>;
}

export function systemCrewDeps(workers: WorkerReaders): CrewDeps {
  const claudeHome = defaultClaudeHome();
  return {
    workers,
    machine: { host: hostname(), directory: machineDirectory, automatic: true,
      inventory(bound) {
        const host = sessionHost();
        if (!host) return loadAgents(systemRunner, ordinaryRoster);
        return host.inventory?.(claudeHome, bound) ?? { ok: false, reason: "Worker inventory unavailable." };
      } },
    runner: systemRunner,
    asyncRunner: systemAsyncRunner,
    claudeHome,
    env: process.env,
    now: () => new Date(),
    liveSessions: () => loadLiveSessions(claudeHome, psProcStarts(systemRunner)),
    agents: () => sessionHost() ? crewHost()?.agents() ?? { ok: true, value: [] } : loadAgents(systemRunner, ordinaryRoster),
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
