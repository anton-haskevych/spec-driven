import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Env } from "../core/env";
import { isRecord } from "../core/frontmatter";
import { sessionStateFile, writeAtomically } from "../core/session-state";
import { sameSource, sessionKey } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, claudeSessionRef } from "../sessions/session-doc";
import { planChangedLine, type PlanShape } from "./plan-diff";

export interface PlanMemory {
  specs(): string[];
  shown(spec: string): PlanShape | undefined;
  show(spec: string, shape: PlanShape): void;
  lastFetch(): FetchTry | undefined;
  triedFetch(at: Date, ok: boolean): void;
}

export interface FetchTry {
  at: Date;
  ok: boolean;
}

interface Stored {
  specs: Record<string, PlanShape>;
  fetch?: { at: string; ok: boolean };
}

export function planMemoryFor(env: Env, dir = tmpdir()): PlanMemory | undefined {
  const ref = claudeSessionRef(env);
  return ref ? planMemoryForSession(ref, dir) : undefined;
}

export function planMemoryForSession(ref: SessionRef, dir = tmpdir()): PlanMemory {
  if (sameSource(ref.source, CLAUDE_CODE_SOURCE)) return sessionPlanMemory(ref.id, dir);
  const key = createHash("sha256").update(sessionKey(ref)).digest("hex");
  return fileMemory(sessionStateFile("plan.ref", key, { dir }));
}

// Each change re-reads the file, so the hook's process and a command's don't drop each other's lines.
export function sessionPlanMemory(sessionId: string, dir = tmpdir()): PlanMemory {
  // Preserve existing native UUID files. Stripping punctuation would join two unrelated sessions.
  const file = /^[\w-]{1,160}$/.test(sessionId)
    ? sessionStateFile("plan", sessionId, { dir })
    : sessionStateFile("plan.id", createHash("sha256").update(sessionId).digest("hex"), { dir });
  return fileMemory(file);
}

function fileMemory(file: string): PlanMemory {
  const change = (edit: (stored: Stored) => Stored) => writeAtomically(file, JSON.stringify(edit(readStored(file))));
  return {
    specs: () => Object.keys(readStored(file).specs),
    shown: (spec) => readStored(file).specs[spec],
    show: (spec, shape) => change((stored) => ({ ...stored, specs: { ...stored.specs, [spec]: shape } })),
    lastFetch() {
      const last = readStored(file).fetch;
      return last ? { at: new Date(last.at), ok: last.ok } : undefined;
    },
    triedFetch: (at, ok) => change((stored) => ({ ...stored, fetch: { at: at.toISOString(), ok } })),
  };
}

export function noticePlanChange(memory: PlanMemory, spec: string, shape: PlanShape): string | undefined {
  const before = memory.shown(spec);
  if (before?.version === shape.version) return undefined;
  memory.show(spec, shape);
  return before ? planChangedLine(before, shape) : undefined;
}

function readStored(file: string): Stored {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!isRecord(parsed) || !isRecord(parsed.specs)) return { specs: {} };
    const fetch = isRecord(parsed.fetch) && typeof parsed.fetch.at === "string" ? { at: parsed.fetch.at, ok: parsed.fetch.ok === true } : undefined;
    return { specs: readShapes(parsed.specs), ...(fetch ? { fetch } : {}) };
  } catch {
    return { specs: {} };
  }
}

function readShapes(specs: Record<string, unknown>): Record<string, PlanShape> {
  return Object.fromEntries(Object.entries(specs).filter((entry): entry is [string, PlanShape] => isShape(entry[1])));
}

function isShape(value: unknown): value is PlanShape {
  if (!isRecord(value) || typeof value.version !== "number" || !Array.isArray(value.phases)) return false;
  return value.phases.every((phase) => isRecord(phase) && typeof phase.id === "string" && Array.isArray(phase.needs) && Array.isArray(phase.tasks));
}
