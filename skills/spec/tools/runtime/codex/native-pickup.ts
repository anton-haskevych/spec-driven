import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { laterStart } from "../../commands/managed-pickup-plan";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { pickupOffer } from "../pickup-offer";
import { resumeChoice } from "../resume-choice";
import { previousTurn, runInstalledCycle, type InstalledCyclePort, type InstalledCycleRequest } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedWriterHost } from "./installed-selection";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { activeOrientation } from "./managed-target-native";
import { bindNativeStep } from "./native-step";
import { savePeerSelection } from "./peer-selection-proof";
import { choosePhase } from "./phase-pickup";
import { initialWriterProject } from "./writer-project";

export { bindNativeStep, discoverNativeStep } from "./native-step";

type Bound = Extract<Awaited<ReturnType<typeof bindNativeStep>>, { ok: true }>["value"];
type Start = Awaited<ReturnType<typeof laterStart>>;
const stale = { ok: false, reason: "Pickup changed or cannot be verified. Repeat the explicit resume request." } as const;
const declined = { ok: false, reason: "Choose one available phase from the current orientation." } as const;
const digest = (text: unknown): text is string => typeof text === "string" && /^[a-f0-9]{64}$/.test(text);

function continuation(text: string, originalTurn: string) {
  const saved = parseJson(text);
  if (!isRecord(saved) || saved.schema !== 1 || saved.turn !== originalTurn || !digest(saved.digest)) return;
  if (saved.stage === "orientation" && digest(saved.continuation))
    return { action: "confirm", confirmed: true, orientation: saved.continuation } as const;
  if (saved.stage !== "sync" || typeof saved.continuation !== "string") return;
  const keys = parseJson(saved.continuation);
  if (!Array.isArray(keys) || keys.length !== 2 || !keys.every(digest)) return;
  return { action: "sync", confirmed: true, syncReceipt: { binding: keys[0]!, digest: keys[1]! } } as const;
}

function proposal(bound: Bound, start: Start) {
  const { args, selection, holder, common, file, origin, captured: { originalTurn, binding } } = bound;
  const base = start ? { ...bound.base, target: start.target } : bound.base;
  const { target, cwd } = base;
  const { spec, phase } = target;
  const text = readEntry(file + ".installed");
  const step = text && continuation(text, originalTurn);
  if (!step) return;
  const next = { ...base, ...step, args: [...args, "--confirmed"] } as const;
  if (previousTurn({ selection, holder, common, request: next }, file, text) !== originalTurn) return;
  const inferred = activeOrientation();
  const offer = pickupOffer(common, selection.own, originalTurn, [binding, origin, selection.claudeRoot,
    selection.codexRoot, common, holder, base, args, text, inferred?.fingerprint]);
  const question = [
    (start ? "Start " : "Resume ") + spec + " phase " + phase + " on " + JSON.stringify(target.branch) + " at " + target.head + " in " + JSON.stringify(cwd) + "?",
    ...(start ? ["The published plan at " + start.main + " completed phase " + start.prior + ". Phase " + phase + " has no previous note."] : []),
    next.action === "sync" ? "Reply “Yes, sync” to reserve the phase temporarily, sync and publish the branch, then stop for a fresh orientation."
      : "This will claim the phase on origin and start shared execution.",
  ].join("\n\n");
  return { next, offer, question };
}

function dispatch(bound: Bound, step: InstalledCycleRequest, approved?: () => boolean) {
  const { input, selection, common, holder, unchanged, captured } = bound;
  const { selectionId, originalTurn } = captured;
  const port: InstalledCyclePort = {
    async read(dir, source, signal) {
      if (approved && !approved()) return stale;
      return input.read(dir, source, signal);
    },
    catalogs: bound.catalogs,
    async authorize(scope, signal) {
      const fresh = await captured.refresh(signal);
      if (!fresh.ok || !unchanged() || scope.common !== common || !isDeepStrictEqual(scope.holder, holder)
        || !isDeepStrictEqual(scope.selection, selection) || !isDeepStrictEqual(scope.request, step)) return stale;
      if (!approved) {
        if (step.action !== "resume" || scope.priorTurn !== undefined || selectionId !== originalTurn) return stale;
      } else if (scope.priorTurn !== originalTurn || !approved()) return declined;
      const completed = approved ? { completed: originalTurn } : {};
      return { ok: true, value: { scope, turn: selectionId, approved: true, restarted: true, ...completed } };
    },
  };
  return runInstalledCycle(step, port);
}

async function alternative(bound: Bound, prior: NonNullable<ReturnType<typeof proposal>>) {
  const { base, native, selection, holder, common, captured, input, catalogs, unchanged } = bound;
  const { cwd, target, generation } = base;
  const project = await initialWriterProject(cwd, native);
  if (!project.ok) return stale;
  const board = await native.read();
  if (!board.ok || !unchanged() || !(await activeOrientation()?.current())) return stale;
  const request = { action: "confirm", target, executionPath: base.executionPath } as const;
  return choosePhase(["resume", target.spec], { request, selection, holder, common }, {
    ...captured, inputs: board.value, generation, project: project.value, runner: systemRunner, env: process.env,
    native: managedReaders, readHost: installedWriterHost(input, catalogs), cwd: () => realpathSync(process.cwd()),
    current: async () => unchanged() && (await captured.refresh()).ok && unchanged(),
  }, prior);
}

async function confirm(bound: Bound, start: Start) {
  const { base, captured } = bound;
  const prior = proposal(bound, start);
  if (!prior || !captured.matchesQuestion(prior.question)) return stale;
  const text = await captured.readReply?.();
  if (!text || !captured.matchesAnswer(text)) return declined;
  const { next, offer } = prior;
  const { target } = next;
  const selected = resumeChoice(text, target.phase, next.action === "sync" ? "sync" : start ? "start" : "resume");
  if (!selected) return declined;
  const changed = selected !== target.phase;
  if (changed && (!activeOrientation() || start || next.action !== "confirm")) return declined;
  const pinned = changed ? undefined : offer.select([captured.binding, captured.selectionId, selected, text]);
  if (!changed && !pinned) return stale;
  const result = changed ? await alternative(bound, prior) : await dispatch(bound, next, pinned);
  if (!result.ok || result.value.kind !== "ready") return result;
  if (captured.peerBinding) {
    savePeerSelection({ cwd: base.cwd, target: { ...target, phase: selected }, generation: base.generation,
      ref: base.expectedOwn, installations: bound.installations, receipt: result.value.receipt,
      instance: { kind: "codex-entry", binding: captured.peerBinding } }, captured.selectionId);
  }
  return { ok: true, value: { kind: "ready", receipt: result.value.receipt, pack: result.value.pack, selectedPhase: selected } } as const;
}

async function pickup(spec: string, phase: string, stage: "question" | "reply", readers?: RestartCatalogs) {
  const observed = await bindNativeStep(spec, phase, stage, "resume", readers);
  if (!observed.ok) return observed;
  const bound = observed.value;
  const { base, args, native, git, holder, unchanged, captured } = bound;
  const start = activeOrientation() ? undefined : await laterStart(base.cwd, base.target, git,
    { own: native.own, user: holder.user }, native.read);
  if (stage === "reply") return confirm(bound, start);
  const first = await dispatch(bound, { ...base, target: start?.target ?? base.target, action: "resume", args });
  if (!first.ok) return first;
  if (first.value.kind !== "orientation") return stale;
  const prepared = proposal(bound, start);
  if (!prepared || !unchanged() || !(await captured.refresh()).ok) return stale;
  const { orientation, syncReceipt, pack } = first.value;
  if (orientation !== prepared.next.orientation || !isDeepStrictEqual(syncReceipt, prepared.next.syncReceipt)
    || !prepared.offer.show()) return stale;
  return { ok: true, value: { kind: "orientation", pack, question: prepared.question } } as const;
}

export function prepareNativePickup(spec: string, phase: string, catalogs?: RestartCatalogs) {
  return pickup(spec, phase, "question", catalogs).catch(() => stale);
}

export function confirmNativePickup(spec: string, phase: string, catalogs?: RestartCatalogs) {
  return pickup(spec, phase, "reply", catalogs).catch(() => stale);
}
