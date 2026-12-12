import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { isPhaseId, normalizePhaseHint } from "../../context/request";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import { defaultBranch, systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSource } from "../identity";
import { readWriterGeneration } from "../writer-contract";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import { installerCatalogs, previousTurn, runInstalledCycle, type InstalledCyclePort, type InstalledCycleRequest } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedSelection, type InstalledSelection } from "./installed-selection";
import { managedReaders } from "./managed";
import { entryFile, readEntry } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { claudePeers } from "./peer-selection";
import { savePeerSelection } from "./peer-selection-proof";

const stale = { ok: false, reason: "Pickup changed or cannot be verified. Repeat the explicit resume request." } as const;
const declined = { ok: false, reason: "The immediate reply did not confirm the exact preceding pickup question." } as const;
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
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

export async function bindNativeStep(spec: string, phase: string, stage: "question" | "reply", mode: "resume" | "handoff" | "update" | "execute",
  readers?: RestartCatalogs) {
  const catalogs = installerCatalogs(readers);
  if (!SPEC_NAME.test(spec) || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase) return stale;
  const cwd = realpathSync(process.cwd());
  const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../../..")));
  if (!assets.ok) return stale;
  const { root, revision } = assets.value;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok) return stale;
  const { own, holder, common } = native.value;
  const captured = await captureRestartCodex({ cwd, expectedOwn: own, revision }, stage, catalogs?.codex);
  if (!captured.ok) return stale;
  const { executionPath, selectionId, refresh, matchesRequest } = captured.value;
  const canonical = executionPath === join(root, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(root, "skills/spec-" + mode + "/SKILL.md")) return stale;
  const request = (canonical ? mode + " " : "") + spec + " " + phase;
  if (!matchesRequest(request)) return stale;
  const git = gitAt(cwd, systemRunner);
  const origin = claimOriginKey(git);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "--short", "HEAD"]);
  const main = defaultBranch(cwd, systemRunner);
  if (!origin.ok || !origin.value || !head.ok || !branch.ok || !main) return stale;
  const target = { spec, phase, branch: branch.value, defaultBranch: main, head: head.value, docs: loadSettings(cwd).docs };
  const unchanged = () => realpathSync(process.cwd()) === cwd && isDeepStrictEqual(claimOriginKey(git), origin);
  const input: InstalledSelection = {
    cwd, executionPath, revision, expectedOwn: own,
    async read(dir, source, signal) {
      if (signal.aborted || dir !== cwd || !unchanged()) return stale;
      const snapshot = { source, cwd, state: "complete" } as const;
      if (sameSource(source, CLAUDE_CODE_SOURCE)) {
        const sessions = await claudePeers(cwd, assets.value, native.value, signal, catalogs?.claude);
        return sessions && unchanged() ? { ok: true, value: { ...snapshot, sessions } } : stale;
      }
      if (!sameSource(source, LOCAL_CODEX)) return stale;
      const row = await refresh(signal);
      return row.ok && unchanged() ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : stale;
    },
  };
  const selected = await installedSelection(input, undefined, catalogs);
  if (!selected.ok || selected.value.selectionId !== selectionId) return stale;
  const selection = selected.value;
  const pair = installedPair(selection);
  if (!pair.ok) return stale;
  const floor = await withWorkspaceLease(cwd, systemRunner, async verifyLease =>
    readWriterGeneration({ projectDir: cwd, own, runner: systemRunner, verifyLease, installations: pair.value, inspectCandidate }));
  if (!floor.ok || !unchanged()) return stale;
  const args = ["--skill", executionPath, "--revision", revision, "--request", request];
  const base = { shared: true, expectedOwn: own, cwd, executionPath, revision, target, generation: floor.value } as const;
  const path = entryFile(git, own, target);
  if (!path.ok) return stale;
  const file = path.value;
  return { ok: true, value: { base, args, selection, input, holder, common, file, git, unchanged, catalogs,
    origin: origin.value, native: native.value, installations: pair.value, captured: captured.value } } as const;
}

async function pickup(spec: string, phase: string, stage: "question" | "reply", readers?: RestartCatalogs) {
  const bound = await bindNativeStep(spec, phase, stage, "resume", readers);
  if (!bound.ok) return bound;
  const { base, args, selection, input, holder, common, file, unchanged, origin, captured } = bound.value;
  const { cwd, target } = base;
  const { binding, originalTurn, selectionId, refresh, matchesQuestion, matchesAnswer } = captured;
  const marker = file + ".installed";
  const resume = { ...base, action: "resume", args } as const;
  const proposal = () => {
    const text = readEntry(marker);
    const step = text && continuation(text, originalTurn);
    if (!step) return;
    const next = { ...base, ...step, args: [...args, "--confirmed"] } as const;
    if (previousTurn({ selection, holder, common, request: next }, file, text) !== originalTurn) return;
    const key = hash([binding, origin, selection.claudeRoot, selection.codexRoot, common, holder, resume, text]);
    const sync = next.action === "sync";
    const answer = sync ? "Yes, sync" : "Yes, resume";
    const question = [
      "Resume " + spec + " phase " + phase + " on " + JSON.stringify(target.branch) + " at " + target.head + " in " + JSON.stringify(cwd) + "?",
      sync ? "Reply “" + answer + "” to reserve the phase temporarily, sync and publish the branch, then stop for a fresh orientation."
        : "Reply “" + answer + "” to claim this phase on origin and start shared execution.",
      "Pickup check " + key,
    ].join("\n\n");
    return { next, question, answer };
  };
  const dispatch = async (step: InstalledCycleRequest) => {
    const port: InstalledCyclePort = {
      read: input.read, catalogs: bound.value.catalogs,
      async authorize(scope, signal) {
        const fresh = await refresh(signal);
        if (!fresh.ok || !unchanged() || scope.common !== common || !isDeepStrictEqual(scope.holder, holder)
          || !isDeepStrictEqual(scope.selection, selection) || !isDeepStrictEqual(scope.request, step)) return stale;
        if (stage === "question") {
          if (step.action !== "resume" || scope.priorTurn !== undefined || selectionId !== originalTurn) return stale;
        } else {
          const prior = proposal();
          if (!prior || scope.priorTurn !== originalTurn || !isDeepStrictEqual(prior.next, step)
            || !matchesQuestion(prior.question) || !matchesAnswer(prior.answer)) return declined;
        }
        const completed = stage === "reply" ? { completed: originalTurn } : {};
        return { ok: true, value: { scope, turn: selectionId, approved: true, restarted: true, ...completed } };
      },
    };
    return runInstalledCycle(step, port);
  };
  if (stage === "reply") {
    const prior = proposal();
    if (!prior || !matchesQuestion(prior.question)) return stale;
    if (!matchesAnswer(prior.answer)) return declined;
    const result = await dispatch(prior.next);
    if (result.ok && result.value.kind === "ready" && captured.peerBinding) {
      savePeerSelection({ cwd, target, generation: base.generation, ref: base.expectedOwn, installations: bound.value.installations,
        receipt: result.value.receipt, instance: { kind: "codex-entry", binding: captured.peerBinding } }, captured.selectionId);
    }
    return result;
  }
  const first = await dispatch(resume);
  if (!first.ok) return first;
  if (first.value.kind !== "orientation") return stale;
  const prepared = proposal();
  if (!prepared || !unchanged() || !(await refresh()).ok) return stale;
  const { orientation, syncReceipt, pack } = first.value;
  if (orientation !== prepared.next.orientation || !isDeepStrictEqual(syncReceipt, prepared.next.syncReceipt)) return stale;
  return { ok: true, value: { kind: "orientation", pack, question: prepared.question } } as const;
}

export function prepareNativePickup(spec: string, phase: string, catalogs?: RestartCatalogs) {
  return pickup(spec, phase, "question", catalogs).catch(() => stale);
}

export function confirmNativePickup(spec: string, phase: string, catalogs?: RestartCatalogs) {
  return pickup(spec, phase, "reply", catalogs).catch(() => stale);
}
