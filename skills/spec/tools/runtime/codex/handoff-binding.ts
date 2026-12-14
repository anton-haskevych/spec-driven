import { isAbsolute, join, relative } from "node:path";
import { phaseInFlightFile } from "../../core/in-flight";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import { originalProof } from "./entry-recovery";
import { previousTurn } from "./entry-success";
import { codexTurn } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedWriterHost } from "./installed-selection";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { originalEntry, workingTurn } from "./native-execute-entry";
import { bindNativeStep } from "./native-step";
import { continuePhase, type PhaseBinding } from "./phase-binding";
import { releasePath } from "./release-decision";

type Target = { spec: string; phase: string; note?: string };
type Source = { observed?: PhaseBinding; catalogs?: RestartCatalogs };
type Mode = "execute" | "resume" | "handoff" | "release";

async function capture(target: Target, mode: Mode, { observed, catalogs }: Source) {
  if (observed) {
    const result = await continuePhase(observed, target, mode);
    if (result.ok) return { ...result.value, completed: (turn: string) => observed.completed(turn) };
    return;
  }
  if (mode === "release") return;
  const { spec, phase } = target;
  const result = await bindNativeStep(spec, phase, mode === "resume" ? "reply" : "question",
    mode, catalogs, mode === "handoff" ? undefined : "feedback");
  if (!result.ok) return;
  const b = result.value;
  if (b.unloaded || (b.base.target.docs === "main" && !b.captured.peerBinding)) return;
  return { ...b, runner: systemRunner, env: process.env, sessions: managedReaders,
    readHost: installedWriterHost(b.input, b.catalogs),
    completed: (turn: string) => codexTurn(b.selection, turn),
    current: async () => b.unchanged() && (await b.captured.refresh()).ok && b.unchanged() };
}

type Bound = NonNullable<Awaited<ReturnType<typeof capture>>>;

function localOrigin({ git }: Bound) {
  const read = (flags: string[]) => git.out(["remote", "get-url", "--all", ...flags, "origin"]);
  const origin = read([]);
  const destination = read(["--push"]);
  return process.env.GIT_ALLOW_PROTOCOL === "file" && origin.ok && destination.ok && isAbsolute(origin.value)
    && !origin.value.includes("\n") && destination.value === origin.value;
}

async function bind(b: Bound, mode: Mode, requestedNote?: string) {
  const scoped = requestedNote !== undefined;
  const { base, file, selection, native, runner, readHost, sessions, common, holder, installations, git, captured: port } = b;
  const held = originalEntry(b);
  if (!held || (held.target.fresh && (!scoped || held.plan.kind !== "files"))) return;
  const { target, op } = held;
  const { cwd, generation, executionPath, target: { head } } = base;
  const entry = originalProof(cwd, op, { ...native, runner });
  if (!entry) return;
  const marker = file + ".handoff";
  const before = readEntry(marker);
  const request = { action: "handoff", target, generation, executionPath, receipt: entry.receipt } as const;
  const recoveringRelease = readEntry(releasePath(common, target)) !== undefined;
  const scope = { selection, common, holder, request, recoveringRelease };
  const ready = () => previousTurn(scope, file, readEntry(file + ".installed"));
  const turn = ready();
  if (!turn) return;
  const explicit = mode === "handoff" || mode === "release";
  const canonical = executionPath === join(selection.codexRoot, "skills/spec/SKILL.md");
  const requestText = (canonical ? mode + " " : "") + target.spec + " " + target.phase;
  const active = async () => {
    if (explicit && !port.matchesRequest(requestText)) return false;
    if (mode === "execute" || mode === "resume") return turn === port.selectionId && await workingTurn(op, port, mode);
    return turn !== port.originalTurn && turn !== port.selectionId && await b.completed(turn);
  };
  const unchanged = () => b.unchanged() && entry.current() && ready() === turn && (!scoped || localOrigin(b));
  const current = async () => unchanged() && await active() && await b.current() && unchanged();
  if (!await current()) return;
  const readers = cycleReaders(scope, { native: sessions, runner, readHost, current });
  const guarded = await readers(cwd, "codex");
  if (!guarded.ok) return;
  const deps = { ...guarded.value, installations, runner, inspectCandidate, now: () => new Date().toISOString() };
  const folder = resolveSpec(cwd, target.spec);
  if (typeof folder === "string") return;
  const path = relative(cwd, join(folder.dir, phaseInFlightFile(target.phase)));
  const binding = [common, holder, base, selection.claudeRoot, selection.codexRoot, turn, entry.receipt];
  return { ...held, git, cwd, file, path, marker, before, common, generation, head, entry, deps, selection,
    port, turn, current, unchanged, binding, executionPath, scoped, requestedNote, recoveringRelease, env: b.env };
}

export type PhaseHandoff = NonNullable<Awaited<ReturnType<typeof bind>>>;

export async function bindHandoff(target: Target, observed: PhaseBinding, mode: "release" | "handoff" = "handoff") {
  const b = await capture(target, mode, { observed });
  if (b && !(target.note !== undefined && readEntry(b.file + ".handoff") !== undefined)) return bind(b, mode);
}

export async function scopedHandoff(target: Target, source: Source) {
  if (process.env.GIT_ALLOW_PROTOCOL !== "file") return;
  for (const mode of ["handoff", "execute", "resume"] as const) {
    const b = await capture(target, mode, source);
    if (!b) continue;
    if (mode === "handoff" && b.captured.originalTurn !== b.captured.selectionId) return;
    if (target.note) return bind(b, mode, target.note);
  }
}
