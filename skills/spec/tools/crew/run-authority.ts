import { lstatSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { isRecord, parseFrontmatter } from "../core/frontmatter";
import type { RunFileStore } from "./deps";
import { controllerToken, parseRunFile } from "./run-state";
import { digest } from "../core/digest";
import { isDeepStrictEqual } from "node:util";
import { sectionLines, withSection } from "../core/markdown-sections";
import { parseJson } from "../core/json";
import { checkoutPath, terminalWord } from "../launch/request";
import { writerInstance } from "../core/writer-instance";
import { withStagedWrite, writeAtomically } from "../core/session-state";

export function pauseIdentity(text: string) {
  const header = parseFrontmatter(text);
  return digest([controllerToken(text), header.kind === "ok" && header.data["scheduling-revision"]]);
}

export const pauseFile = (store: RunFileStore) =>
  join(dirname(dirname(store.path)), "pause-" + basename(store.path));

export function pendingPause(store: RunFileStore, text: string) {
  return readIfPresent(pauseFile(store)) === pauseIdentity(text);
}


const heading = "Delegated successor";
export interface Binding {
  machine: string;
  repository: string;
  checkout: string;
  epoch: string;
  runtime: "codex" | "claude";
  generation: string;
  revision: string;
}
interface First { job: string; key: string; phase: string }
interface Authority {
  binding: Binding;
  controller: string;
  id: string;
}
interface RoutineGrant extends Authority {
  version: 2;
  stage: "routine";
  attempt?: never;
  job?: never;
}
interface SuccessorGrant extends Authority, First {
  version: 1;
  stage: "watch" | "ready" | "attempt" | "spent" | "held";
  attempt?: string;
}
export type Grant = SuccessorGrant | RoutineGrant;

export function writeGrant(text: string, grant: Grant) {
  return withSection(text, heading, [JSON.stringify(grant)]);
}

export function issueGrant(text: string, binding: Binding, first?: First) {
  const authority = { id: crypto.randomUUID(), binding, controller: pauseIdentity(text) };
  return writeGrant(text, first ? { ...authority, version: 1, ...first, stage: "watch" }
    : { ...authority, version: 2, stage: "routine" });
}

export function storedGrant(text: string): Grant | undefined {
  if (text.split("\n").filter(s => s.trim() === "## " + heading).length !== 1) return;
  const lines = sectionLines(text, heading);
  const g = lines.length === 1 && parseJson(lines[0]!);
  return validGrant(g) && JSON.stringify(g) === lines[0] ? g : undefined;
}

function validGrant(g: unknown): g is Grant {
  if (!isRecord(g) || !isRecord(g.binding)) return false;
  const b = g.binding;
  if (typeof b.repository !== "string" || !checkoutPath(b.repository) || typeof b.checkout !== "string" || !checkoutPath(b.checkout)
    || (b.runtime !== "codex" && b.runtime !== "claude") || typeof b.revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(b.revision)
    || typeof b.generation !== "string" || !/^[a-f0-9]{64}$/.test(b.generation)
    || ![b.machine, b.epoch, g.id, g.controller].every(v => typeof v === "string" && terminalWord(v))
    || Object.keys(b).length !== 7) return false;
  if (g.version === 2) return g.stage === "routine" && Object.keys(g).length === 5;
  if (g.version !== 1 || ![g.job, g.key, g.phase].every(v => typeof v === "string" && terminalWord(v))
    || typeof g.stage !== "string" || !["watch", "ready", "attempt", "spent", "held"].includes(g.stage)
    || (g.stage === "attempt" ? typeof g.attempt !== "string" || !terminalWord(g.attempt) : g.attempt !== undefined)
    || Object.keys(g).length !== (g.attempt ? 9 : 8)) return false;
  return true;
}

export function activeGrant(text: string, context: Binding) {
  const run = parseRunFile(text);
  const grant = storedGrant(text);
  if (grant && run.state === "running" && (grant.version === 2 || run.spec) && run.runner && run.overseer && !run.handedOff
    && run.controllerMachine === context.machine && grant.controller === pauseIdentity(text)
    && isDeepStrictEqual(grant.binding, context) && grant.stage !== "spent" && grant.stage !== "held") return grant;
}

// An older writer can restore identical run bytes after a pause and resume.
// Only a serialized, grant-aware writer can renew the file instance witness.
const witness = (path: string) => join(dirname(dirname(path)), "writer-" + basename(path));
// Rename changes ctime. The staged image keeps its inode, birth time and last content write.
function staged(path: string, text: string) {
  const mtime = lstatSync(path, { bigint: true }).mtimeNs;
  return digest([writerInstance(path).slice(0, 3), String(mtime), text]);
}

export function witnessed(path: string, text: string) {
  const proof = readIfPresent(witness(path));
  if (!proof) return false;
  const [sealed, pending] = proof.split(" ");
  return sealed === digest([writerInstance(path), text]) || (!!pending && pending === staged(path, text));
}

export async function observeControl<T>(store: RunFileStore, before: string | undefined, action: () => T | Promise<T>) {
  const prior = before ? storedGrant(before) : undefined;
  const trusted = !prior || witnessed(store.path, before!);
  const allowed = (text: string) => {
    const grant = storedGrant(text);
    return grant && (trusted || grant.id !== prior?.id);
  };
  const result = await withStagedWrite(store.path, (scratch, text) => {
    if (!allowed(text)) return;
    const current = store.read();
    const previous = current && witnessed(store.path, current) ? digest([writerInstance(store.path), current]) : "-";
    writeAtomically(witness(store.path), previous + " " + staged(scratch, text));
  }, action);
  const next = store.read();
  if (next && next !== before && allowed(next))
    writeAtomically(witness(store.path), digest([writerInstance(store.path), next]));
  return result;
}
