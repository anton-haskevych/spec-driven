import { fullCommit } from "../core/commit";
import type { StageB } from "../runtime/claude/handoff-authority-question";
import { answer } from "./installed-claude-file-stream";

type Approval = StageB["pickup"];
type Scope = Approval["scope"];
const hash = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

export function startPrompt(scope: Scope, pin: unknown[]) {
  const { firstStart, confirmation, generation, packDigest, codex } = scope;
  if (!firstStart || firstStart.prior !== "1" || confirmation.phase !== "2" || confirmation.spec !== "alpha"
    || !confirmation.fresh || confirmation.plan !== "files" || confirmation.docs !== "main"
    || !fullCommit(confirmation.head) || !fullCommit(confirmation.main)) return;
  const { step } = firstStart;
  return [
    "Scripted QA first start of alpha phase 2 in " + confirmation.cwd,
    "Phase 1 completed at " + confirmation.main + ". Branch " + confirmation.branch + " at " + confirmation.head + ".",
    step === "sync" ? "Reserve phase 2 temporarily, sync and publish the unchanged tree, release the claim and stop?"
      : "Claim phase 2 on origin and begin work from the published plan?",
    "Reply “" + answer[step] + "” and obtain separate controller approval.",
    "First start check " + hash(JSON.stringify([pin, generation, confirmation, packDigest, codex, firstStart])),
  ].join("\n");
}

