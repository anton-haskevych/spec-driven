import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { sameSession } from "../identity";
import type { DrainedApproval, DrainedRequest } from "../writer-drained";
import { runDrainedTransition } from "./drained-transition";
import { readRestartHost } from "./host-restart";
import type { RestartCatalogs } from "./installed-restart";
import { managedReaders } from "./managed";

type Action = DrainedRequest["action"];
const stale = { ok: false, reason: "Recovery evidence changed or is unavailable. Keep the current writer contract." } as const;
const declined = { ok: false, reason: "The immediate reply did not confirm this writer transition." } as const;

function marker(common: string) {
  const dir = stateDirIn(common);
  const file = join(dir, "writer-floor.json");
  const info = lstatSync(file);
  if (!lstatSync(dir).isDirectory() || !info.isFile() || info.nlink !== 1 || info.size > 64_000) return;
  const text = readFileSync(file, "utf8");
  const data = parseJson(text);
  if (isRecord(data) && typeof data.generation === "string") return { text, generation: data.generation };
}

function prompt(approval: DrainedApproval, binding: string) {
  const { selectionId, ...scope } = approval;
  const rebind = scope.operation.action === "rebind";
  const action = rebind ? "Update the existing writer record to the current Claude and Codex packages" : "Restore Claude-only spec writing";
  const answer = rebind ? "Yes, rebind" : "Yes, roll back";
  const check = Bun.CryptoHasher.hash("sha256", JSON.stringify([scope, binding]), "hex").slice(0, 32);
  const question = [
    action + " in the local checkout at " + JSON.stringify(scope.cwd) + "?",
    ...(scope.handoff ? ["The verified completed handoff receipts will be archived locally."] : []),
    ...(scope.release ? ["The verified completed claim release will be retired locally."] : []),
    "Reply “" + answer + "” to confirm. This changes only local writer state. Nothing is published and no permissions change.",
    "Recovery check " + check,
  ].join("\n\n");
  return { question, answer };
}

export async function nativeRebind(stage: "question" | "reply", action: Action, readers?: RestartCatalogs): Promise<Result<string | true>> {
  try {
    if ((stage !== "question" && stage !== "reply") || (action !== "rollback" && action !== "rebind")) return stale;
    const host = await readRestartHost(stage, readers);
    if (!host.ok) return stale;
    const { input, common, originKey, capture, catalogs, unchanged, holder } = host;
    if (input.executionPath !== join(import.meta.dir, "../../../../..", "skills/spec/SKILL.md")
      || !capture.matchesRequest(action + " writers")) return stale;
    const before = marker(common);
    if (!before) return stale;
    const operation = { action, originKey, generation: before.generation };
    let question: string | undefined;
    let refused = false;
    const result = await runDrainedTransition(input, operation, async scope => {
      if (scope.selectionId !== capture.selectionId || scope.common !== common || scope.cwd !== input.cwd
        || !sameSession(scope.own, input.expectedOwn) || !isDeepStrictEqual(scope.holder, holder)
        || scope.executionPath !== input.executionPath || !isDeepStrictEqual(scope.operation, operation)) return stale;
      const fresh = await capture.refresh();
      if (!fresh.ok || !unchanged() || marker(common)?.text !== before.text) return stale;
      const expected = prompt(scope, capture.binding);
      if (stage === "question") {
        question = expected.question;
        return declined;
      }
      if (!capture.matchesQuestion(expected.question)) return stale;
      if (!capture.matchesAnswer(expected.answer)) {
        refused = true;
        return declined;
      }
      return { ok: true, value: true };
    }, { runner: systemRunner, readers: managedReaders, ...(catalogs && { catalogs: () => catalogs }) });
    if (stage === "question") return question && !result.ok ? { ok: true, value: question } : stale;
    return refused ? declined : result;
  } catch { return stale; }
}
