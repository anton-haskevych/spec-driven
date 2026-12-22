import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createExclusive, errorCode } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import type { SessionRef, SourceRef } from "../runtime/sessions";
import type { WorkerReservation } from "./worker-ownership";

// A crew launch was closed and its phase may have gone to someone else. Written once and never changed.
export interface LaunchReleased {
  schemaVersion: 1;
  launchKey: string;
  target: WorkerReservation["target"];
  run: string;
  cwd: string;
  source: SourceRef;
  session: string;
  backgroundId?: string;
  // Heads that could not be read are left out, and so is everything counted from them.
  startHead?: string;
  endHead?: string;
  ownCommits?: number;
  doneTasks?: string[];
  at: string;
}

export interface ReleasedLaunch {
  file: string;
  // Missing when the file is damaged. Its name still says which worker it refuses.
  fact?: LaunchReleased;
}

const NAME = /^launch-released-([a-f0-9]{64})-.+\.json$/;
const CLAUDE_BACKGROUND_ID = 8;

function workerKey({ source, id }: SessionRef): string {
  const worker = source.runtime === "claude" ? id.slice(0, CLAUDE_BACKGROUND_ID) : id;
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([source.runtime, source.key, worker]), "hex");
}

const folder = (repository: string) => stateDirIn(repository, "crew", "briefs");

function isFact(value: unknown): value is LaunchReleased {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.target) || !isRecord(value.source)) return false;
  const { target, source, startHead, endHead, ownCommits, doneTasks, backgroundId } = value;
  const text = (field: unknown) => typeof field === "string" && field !== "";
  const optional = (field: unknown) => field === undefined || text(field);
  return (target.kind === "execute" || target.kind === "babysit") && (source.runtime === "claude" || source.runtime === "codex")
    && [target.spec, target.id, source.key, value.launchKey, value.run, value.cwd, value.session].every(text)
    && [startHead, endHead, backgroundId].every(optional)
    && typeof value.at === "string" && Number.isFinite(Date.parse(value.at))
    && (ownCommits === undefined || (typeof ownCommits === "number" && Number.isSafeInteger(ownCommits) && ownCommits >= 0))
    && (doneTasks === undefined || (Array.isArray(doneTasks) && doneTasks.every(text)));
}

// The launch key is in the name, so a file that is already there describes this launch. A stopped close repeats this.
export function writeReleased(repository: string, fact: LaunchReleased): void {
  const dir = folder(repository);
  mkdirSync(dir, { recursive: true });
  const name = "launch-released-" + workerKey({ source: fact.source, id: fact.session }) + "-" + fact.launchKey + ".json";
  createExclusive(join(dir, name), JSON.stringify(fact), crypto.randomUUID());
}

function names(dir: string): string[] {
  try { return readdirSync(dir); }
  catch (error) {
    if (errorCode(error) === "ENOENT") return [];
    throw error;
  }
}

export function readReleased(repository: string, worker?: SessionRef): ReleasedLaunch[] {
  const dir = folder(repository);
  const key = worker && workerKey(worker);
  return names(dir).filter(name => NAME.test(name) && (!key || NAME.exec(name)?.[1] === key)).map(name => {
    const file = join(dir, name);
    const fact = readFact(file);
    return { file, ...(fact && { fact }) };
  });
}

function readFact(file: string): LaunchReleased | undefined {
  try {
    const value = parseJson(readFileSync(file, "utf8"));
    return isFact(value) ? value : undefined;
  } catch { return undefined; }
}
