import { AsyncLocalStorage } from "node:async_hooks";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { claimOriginKey } from "../../claims/managed-store";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { readSpecFields } from "../../graph/spec-fields";
import { captureRestartCodex } from "./active-capture";
import { inspectCandidate } from "./candidate";
import type { RestartCatalogs } from "./installed-restart";
import { managedReaders } from "./managed";
import { parseTargetRequest, resolveManagedTarget, type ManagedTarget } from "./managed-target";
import { initialWriterProject } from "./writer-project";

const stale = { ok: false, reason: "Verify the exact active spec request, checkout and ownership before selecting work." } as const;

async function captureTarget(args: string[], stage: "question" | "reply", catalogs?: RestartCatalogs) {
  const request = parseTargetRequest(args, () => true);
  if (!request) return stale;
  const cwd = realpathSync(process.cwd());
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok) return stale;
  const { root, revision } = assets.value;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok) return native;
  const { own } = native.value;
  const paired = async () => (await initialWriterProject(cwd, native.value)).ok;
  if (!await paired()) return stale;
  const captured = await captureRestartCodex({ cwd, expectedOwn: own, revision }, stage, catalogs?.codex);
  if (!captured.ok) return captured;
  const { executionPath, matchesRequest } = captured.value;
  const canonical = executionPath === join(root, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(root, "skills", "spec-" + request.mode, "SKILL.md")) return stale;
  const text = canonical ? request.request : args.slice(1).join(" ");
  if (!matchesRequest(text)) return stale;
  return { ok: true, value: { cwd, revision, native: native.value, paired, captured: captured.value, text } } as const;
}

async function observeTarget(argv: readonly string[], stage: "question" | "reply", catalogs?: RestartCatalogs) {
  try {
    const args = [...argv];
    const active = await captureTarget(args, stage, catalogs);
    if (!active.ok) return active;
    const { cwd, revision, native, paired, captured, text } = active.value;
    const { own, holder, read } = native;
    const { executionPath, refresh, binding, originalTurn, selectionId } = captured;
    const git = gitAt(cwd, systemRunner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) return stale;
    const actor = { own, holder, originKey: origin.value };
    const live = () => realpathSync(process.cwd()) === cwd && isDeepStrictEqual(origin, claimOriginKey(git));
    const observe = async (leased?: RuntimeBoardInputs) => {
      if (!live()) return stale;
      const observed = leased ? { ok: true, value: leased } : await read();
      if (!observed.ok || observed.value.currentPath !== cwd) return stale;
      const inputs = observed.value;
      const selected = resolveManagedTarget(args, inputs, actor);
      if (!selected.ok) return selected;
      const { spec } = selected.value;
      const folder = resolveSpec(cwd, spec);
      if (typeof folder === "string" || (!leased && !await paired()) || !(await refresh()).ok || !live()) return stale;
      const tree = inputs.worktrees.find(row => row.path === cwd);
      const { plans } = inputs;
      const scope = structuredClone({ target: selected.value, tree, main: inputs.base.sha, state: plans.state(folder),
        fields: readSpecFields(folder.dir, plans.fields(spec)), node: inputs.nodes.get(spec),
        tip: plans.record.kind === "read" ? plans.record.view.tip : null,
        local: inputs.documents.filter(row => row.claim.spec === spec),
        remote: inputs.remoteDocuments?.filter(row => row.document.claim.spec === spec) });
      return { ok: true, value: scope } as const;
    };
    const initial = await observe();
    if (!initial.ok) return initial;
    const fingerprint = Bun.CryptoHasher.hash("sha256", JSON.stringify([text, actor, binding, originalTurn, initial.value]), "hex");
    return { ok: true, value: {
      cwd, own, revision, executionPath, selectionId, originalTurn, stage, fingerprint,
      request: text, target: structuredClone(initial.value.target),
      // The claim reader already checked writer participation under the exact claim lock.
      async currentAtClaim(inputs: RuntimeBoardInputs) {
        return isDeepStrictEqual(await observe(inputs), initial);
      },
      async current() {
        try { return isDeepStrictEqual(await observe(), initial); }
        catch { return false; }
      },
    } } as const;
  } catch { return stale; }
}

export async function readManagedTarget(argv: readonly string[], catalogs?: RestartCatalogs) {
  const result = await observeTarget(argv, "question", catalogs);
  if (!result.ok) return result;
  const { request, target, current } = result.value;
  return { ok: true, value: { request, target, current } } as const;
}

type Bound = Extract<Awaited<ReturnType<typeof observeTarget>>, { ok: true }>["value"];
const orientation = new AsyncLocalStorage<Bound>();

export function activeOrientation() {
  const bound = orientation.getStore();
  if (!bound) return;
  const { current, currentAtClaim, ...selection } = bound;
  return { ...structuredClone(selection), current, currentAtClaim };
}

export async function withManagedOrientation<T>(argv: readonly string[], stage: "question" | "reply",
  catalogs: RestartCatalogs | undefined, run: (target: ManagedTarget) => Promise<T>): Promise<Result<T>> {
  if (orientation.getStore() || (stage === "reply" && argv[0] !== "resume")) return stale;
  const resolved = await observeTarget(argv, stage, catalogs);
  if (!resolved.ok) return resolved;
  const { target, current } = resolved.value;
  if (target.ownership === "self") return { ok: false,
    reason: "This session already holds " + target.spec + " phase " + target.phase + ". Verify the existing entry before continuing." };
  if (!await current()) return stale;
  return { ok: true, value: await orientation.run(resolved.value, () => run(structuredClone(target))) };
}
