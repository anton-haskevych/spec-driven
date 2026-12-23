import { lstatSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { enclosingWriter } from "../workspaces/admission";
import { identifyLauncher, retireLauncher, type Launcher } from "../workspaces/interrupted-launch";
import type { Published } from "./publish";
import type { Pushed, PushGate } from "./push";
import type { PushWatch } from "./push-watch";
import { checkScope, commitAt, publicationScope, type SaveScope } from "./save-scope";

export type Step = "branch" | "snapshot" | "final" | "resolution" | "catch-up";
export interface Proposal {
  step: Step;
  branch: string;
  expected: string;
  commit: string;
  paths: string[];
}

export interface Progress {
  source: string;
  pending?: Proposal;
  accepted?: Step;
  first?: Pushed;
  snapshot?: Omit<Extract<Published, { kind: "published" }>, "snapshotMerged">;
  merge?: string;
  resolution?: string;
  warnings: string[];
}

export interface Save {
  git: Git;
  scope: SaveScope;
  state: Progress;
  watch?: PushWatch;
  gate: PushGate;
  check(head?: string): void;
  record(): void;
  finish(): void;
}

interface Entry {
  key: string;
  generation: string;
  sender?: Launcher;
  progress?: Progress;
}

const occupied = "publication in progress or ownership changed. Preserve the original save.";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function saveFile(common: string, branch: string) {
  return stateDirIn(common, "publication-" + digest(branch) + ".json");
}

function read(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error(occupied);
  return readIfPresent(file);
}

function decode(text: string): Entry {
  const data = parseJson(text);
  if (!isRecord(data) || !isRecord(data.entry) || data.digest !== digest(data.entry)) throw Error(occupied);
  const { key, generation, progress, sender } = data.entry;
  if (typeof key !== "string" || typeof generation !== "string" || (sender && (!isRecord(sender) || sender.launchKey !== key)))
    throw Error(occupied);
  if (progress && (!isRecord(progress) || typeof progress.source !== "string" || !fullCommit(progress.source)
    || !Array.isArray(progress.warnings))) throw Error(occupied);
  return { key, generation, sender: sender as Launcher | undefined, progress: progress as Progress | undefined };
}

export function pendingSave(common: string, branch: string) {
  const text = read(saveFile(common, branch));
  return text !== undefined && !!decode(text).progress;
}

function previous(scope: SaveScope, file: string, text: string | undefined, runner: Runner) {
  if (text === undefined) return;
  const { progress, sender, key } = decode(text);
  if (progress && key !== scope.key) throw Error(occupied);
  if (sender) {
    if (!Number.isSafeInteger(sender.pid) || !/^[a-f0-9-]{36}$/.test(sender.nonce)) throw Error(occupied);
    const marker = stateDirIn(scope.common, "workspace.legacy-" + sender.pid + "-" + sender.nonce);
    if (lstatSync(marker, { throwIfNoEntry: false }) && (key !== scope.key ||
      !retireLauncher(scope.common, sender, runner, () => read(file) === text, []))) throw Error(occupied);
  }
  return progress;
}

export function openSave(git: Git, runner: Runner, main: string, command: string, gate: PushGate, spec?: string): Save {
  const scope = publicationScope(git, main, command, spec);
  const file = saveFile(scope.common, scope.branch);
  mkdirSync(dirname(file), { recursive: true });
  let text = read(file);
  const prior = previous(scope, file, text, runner);
  const sender = identifyLauncher(scope.common, scope.key, runner);
  if (enclosingWriter.getStore() && !sender) throw Error("cannot verify publication writer");
  const generation = crypto.randomUUID();
  const state: Progress = prior ?? { source: commitAt(git), warnings: [] };
  const write = (progress?: Progress) => {
    const entry = { key: scope.key, generation, sender, progress };
    const next = JSON.stringify({ entry, digest: digest(entry) });
    if (!changeIfUnchanged(file, text, next)) throw Error(occupied);
    text = next;
  };
  function check(head?: string) {
    checkScope(git, scope, head);
    if (read(file) !== text) throw Error(occupied);
  }
  write(state);
  return { git, scope, state, gate, check, record: () => write(state), finish: () => write() };
}
