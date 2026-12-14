import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Runner } from "../../core/run";
import { identity, writerInstance } from "../../core/writer-instance";
import type { MachineIndex } from "../../crew/machine-index";
import { participant } from "../../crew/machine-participants";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../launch/request";
import { launchTitle, parseLaunchTitle, SPEC_NAME } from "../../launch/title";
import { GENERATION } from "../writer-contract";
import { readEntry } from "./managed-entry-intent";
import type { Native } from "./crew-registry-read";
import { nativeStart, rootEvidence, type NativeStart } from "./machine-roots";

interface Observer { thread: string; cwd: string }
export interface Assignment extends Observer, NativeStart { repository: string; spec: string; phase: string }

export interface Trial {
  cwd: string;
  native: Native;
  runner: Runner;
  spec: string;
  origin: string;
  generation: string;
}

const token = (v: unknown): v is string => typeof v === "string" && v.trim() === v && terminalWord(v);

function folder(path: string) {
  const stat = lstatSync(path, { bigint: true });
  if (!stat.isDirectory() || !checkoutPath(path) || realpathSync.native(path) !== path) throw Error("invalid participant directory");
  return identity(stat).slice(0, 3);
}

function observer(value: unknown): value is Observer {
  return isRecord(value) && token(value.thread) && typeof value.cwd === "string"
    && isDeepStrictEqual(value, { thread: value.thread, cwd: value.cwd });
}

function assignment(value: unknown): value is Assignment {
  if (!isRecord(value)) return false;
  const { thread, turn, rollout, offset, cwd, repository, spec, phase } = value;
  return nativeStart(value) && [cwd, repository, spec, phase].every(token) && typeof spec === "string" && typeof phase === "string"
    && parseLaunchTitle(launchTitle(spec, "execute", phase))?.phase === phase
    && isDeepStrictEqual(value, { thread, turn, rollout, offset, cwd, repository, spec, phase });
}

function baseline(value: unknown, directory: string, machine: string): value is MachineIndex | "initial" {
  if (value === "initial") return true;
  if (!isRecord(value)) return false;
  const { epoch, revision, repositories } = value;
  return token(epoch) && token(revision) && Array.isArray(repositories) && repositories.length > 0
    && repositories.every(r => typeof r === "string" && checkoutPath(r))
    && isDeepStrictEqual(value, { directory, machine, epoch, revision, repositories, configured: [LOCAL_CODEX] });
}

function decode(text: string, directory: string, trial: Trial) {
  const data = parseJson(text);
  if (!isRecord(data)) return;
  const { installer, assignments, observers, prior } = data;
  const { generation, spec, native: { common, own, holder: { host: machine } } } = trial;
  if (!baseline(prior, directory, machine) || !nativeStart(installer)
    || !Array.isArray(assignments) || !assignments.every(assignment) || !Array.isArray(observers) || !observers.every(observer)
    || !isDeepStrictEqual(data, { schema: 1, machine, common, generation, spec, configured: [LOCAL_CODEX],
      installer: { thread: installer.thread, turn: installer.turn, rollout: installer.rollout, offset: installer.offset }, assignments, observers, prior })) return;
  const ids = [own.id, ...assignments.map(a => a.thread), ...observers.map(a => a.thread)];
  if (installer.thread === own.id || new Set(ids).size !== ids.length || assignments.some(a => a.thread === installer.thread)
    || (prior !== "initial" && prior.repositories.includes(common))) return;
  return { assignments, observers, prior, installer };
}

function verifyExternal({ runner, native }: Trial, assignments: Assignment[], observers: Observer[]) {
  const bindings = new Map<string, string[]>();
  for (const row of assignments) {
    const { cwd, repository } = row;
    if (bindings.has(cwd)) continue;
    const dir = gitCommonDir(gitAt(cwd, runner));
    if (!dir.ok || realpathSync.native(dir.value) !== repository || repository === native.common) return;
    bindings.set(cwd, [...folder(cwd), ...folder(repository)]);
  }
  return { bindings, observers: observers.map(o => folder(o.cwd)) };
}

// Only the machine installer can establish the initial population and freeze outside admissions.
// A repository, daemon listing or missing membership file cannot supply that evidence.
export function readCensus(directory: string, trial: Trial) {
  const { native, origin, generation, spec, cwd, runner } = trial;
  const path = join(directory, "crew-census.json");
  const owner = lstatSync(directory);
  if (owner.uid !== process.getuid?.() || (owner.mode & 0o022) || !owner.isDirectory()) return;
  const stat = lstatSync(path);
  const text = readEntry(path);
  const marker = join(origin, "spec-driven-worker-trial");
  if (!text || stat.uid !== process.getuid?.() || (stat.mode & 0o077) || stat.nlink !== 1
    || process.env.GIT_ALLOW_PROTOCOL !== "file" || !GENERATION.test(generation) || !SPEC_NAME.test(spec)
    || dirname(cwd) !== dirname(origin) || cwd === origin || native.common !== join(cwd, ".git")) return;
  const census = decode(text, directory, trial);
  if (!census || census.observers.some(o => o.cwd === cwd || o.cwd.startsWith(cwd + "/"))) return;
  const git = gitAt(cwd, runner);
  const bare = gitAt(origin, runner).out(["rev-parse", "--is-bare-repository"]);
  if (!bare.ok || bare.value !== "true" || ![[], ["--push"]].every(flags => {
    const url = git.out(["remote", "get-url", ...flags, "--all", "origin"]);
    return url.ok && url.value === origin;
  })) return;
  const stamp = () => [writerInstance(path), writerInstance(marker), ...[origin, directory, cwd, native.common].map(folder)];
  const roots = () => [rootEvidence(directory, census.installer),
    ...census.assignments.map(a => rootEvidence(directory, a, a.cwd))];
  const proof = roots();
  if (proof.some(e => !e)) return;
  const pinned = stamp();
  const external = verifyExternal(trial, census.assignments, census.observers);
  if (!external) return;
  const current = () => isDeepStrictEqual(stamp(), pinned) && isDeepStrictEqual(proof, roots()) && readEntry(path) === text && readEntry(marker) === generation
    && census.observers.every((o, i) => isDeepStrictEqual(folder(o.cwd), external.observers[i]))
    && census.assignments.every(({ cwd, repository }) => {
      const records = participant(repository);
      return !!records && !records.workers.length && !records.launches.length && !records.claims.length
        && isDeepStrictEqual(external.bindings.get(cwd), [...folder(cwd), ...folder(repository)]);
    });
  if (!current()) return;
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify([text, pinned, [...external.bindings], external.observers, proof]), "hex");
  return { ...census, current, digest };
}

export type Census = NonNullable<ReturnType<typeof readCensus>>;
