import { basename, dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { isRecord, parseFrontmatter } from "../core/frontmatter";
import type { RunFileStore } from "./deps";
import { controllerToken, parseRunFile } from "./run-state";
import { digest } from "./wait-state";
import { isDeepStrictEqual } from "node:util";
import { sectionLines, withSection } from "../core/markdown-sections";
import { parseJson } from "../core/json";
import { checkoutPath, terminalWord } from "../launch/request";
import { writerInstance } from "../core/writer-instance";
import { writeAtomically } from "../core/session-state";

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
export interface Grant extends First {
  binding: Binding;
  controller: string;
  version: 1;
  id: string;
  stage: "watch" | "ready" | "attempt" | "spent" | "held";
  attempt?: string;
}
export function writeGrant(text: string, grant: Grant) {
  return withSection(text, heading, [JSON.stringify(grant)]);
}

export function issueGrant(text: string, binding: Binding, first: First) {
  return writeGrant(text, { version: 1, id: crypto.randomUUID(), binding, controller: pauseIdentity(text), ...first, stage: "watch" });
}

export function storedGrant(text: string): Grant | undefined {
  if (text.split("\n").filter(s => s.trim() === "## " + heading).length !== 1) return;
  const lines = sectionLines(text, heading);
  const g = lines.length === 1 && parseJson(lines[0]!);
  return validGrant(g) && JSON.stringify(g) === lines[0] ? g : undefined;
}

function validGrant(g: unknown): g is Grant {
  if (!isRecord(g) || !isRecord(g.binding) || g.version !== 1) return false;
  const b = g.binding;
  if (typeof b.repository !== "string" || !checkoutPath(b.repository) || typeof b.checkout !== "string" || !checkoutPath(b.checkout)
    || (b.runtime !== "codex" && b.runtime !== "claude") || typeof b.revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(b.revision)
    || typeof b.generation !== "string" || !/^[a-f0-9]{64}$/.test(b.generation)
    || ![b.machine, b.epoch, g.id, g.job, g.key, g.phase, g.controller].every(v => typeof v === "string" && terminalWord(v))
    || typeof g.stage !== "string" || !["watch", "ready", "attempt", "spent", "held"].includes(g.stage)
    || (g.stage === "attempt" ? typeof g.attempt !== "string" || !terminalWord(g.attempt) : g.attempt !== undefined)
    || Object.keys(b).length !== 7 || Object.keys(g).length !== (g.attempt ? 9 : 8)) return false;
  return true;
}

export function activeGrant(text: string, context: Binding) {
  const run = parseRunFile(text);
  const grant = storedGrant(text);
  if (grant && run.state === "running" && run.spec && run.runner && run.overseer && !run.handedOff
    && run.controllerMachine === context.machine && grant.controller === pauseIdentity(text)
    && isDeepStrictEqual(grant.binding, context) && grant.stage !== "spent" && grant.stage !== "held") return grant;
}

// An older writer can restore identical run bytes after a pause and resume.
// Only a serialized, grant-aware writer can renew the file instance witness.
const witness = (path: string) => join(dirname(dirname(path)), "writer-" + basename(path));
export function witnessed(path: string, text: string) {
  return readIfPresent(witness(path)) === digest([writerInstance(path), text]);
}

export function observeControl(store: RunFileStore, before?: string) {
  const prior = before ? storedGrant(before) : undefined;
  const trusted = !prior || witnessed(store.path, before!);
  return () => {
    const next = store.read();
    const grant = next && storedGrant(next);
    if (grant && (trusted || grant.id !== prior?.id) && next !== before)
      writeAtomically(witness(store.path), digest([writerInstance(store.path), next]));
  };
}
