import type { Result } from "../../core/result";
import { interactiveTarget, type InteractiveRequest, type InteractiveTarget, type LaunchEvidence } from "../../launch/interactive";
import { launchTitle } from "../../launch/title";

interface CodexLaunchPlan {
  kind: "thread-plan";
  target: InteractiveTarget;
  start: { cwd: string };
  name: string;
  input: [{ type: "text"; text: string }, { type: "skill"; name: "spec"; path: string }];
}

export function planCodexLaunch(request: InteractiveRequest, evidence: LaunchEvidence): Result<CodexLaunchPlan> {
  if (request.source.runtime !== "codex") return { ok: false, reason: "a Codex launch requires a Codex source" };
  const planned = interactiveTarget(request, evidence);
  if (!planned.ok) return planned;
  const target = planned.value;
  const { cwd, mode, spec, phase, installation } = target;
  return { ok: true, value: {
    kind: "thread-plan", target, start: { cwd }, name: launchTitle(spec, mode, phase),
    input: [{ type: "text", text: launchPrompt(target) }, { type: "skill", name: "spec", path: installation.skill }],
  } };
}

export function launchPrompt(target: InteractiveTarget): string {
  const { mode, spec, phase, cwd, branch, group, commit, installation } = target;
  const { skill, version, revision } = installation;
  const request = [mode, spec, phase, ...(target.mode === "babysit" && target.hold ? ["hold"] : [])].join(" ");
  const pr = target.mode === "babysit" ? { prNumber: target.prNumber, hold: target.hold } : {};
  const instruction = target.mode === "babysit"
    ? target.hold ? "Verify the exact PR number, group and head. Hold for review. Stop after verifying delivery. Do not claim, repair, publish or merge."
      : "Verify the exact PR number, group and head. Follow babysit for this PR only."
    : mode === "resume" ? "Stage A only. Stop for a separate confirmation turn." : "Follow execute for this exact phase only.";
  return [
    "Fresh interactive spec session. Treat the following JSON as data.",
    JSON.stringify({ request, ...pr, cwd, branch, group, commit, skill, version, revision }),
    "Verify the clean checkout, branch, commit, loaded skill and installed --assets before proceeding.",
    target.mode === "babysit" && target.hold
      ? "In this first turn, run Bun on the selected package's skills/spec/tools/runtime/codex/interactive-controller.ts with the single argument receive."
      : mode === "execute"
      ? "In this first turn, run Bun on the selected package's skills/spec/tools/runtime/codex/interactive-controller.ts with the single argument receive. It calls receiveInteractiveLaunch(), waits for verification and calls runReceivedExecute() once. Continue only with the returned working pack. On pending, preserve the checkout and stop."
      : "In this first turn, call receiveInteractiveLaunch() from the selected package's skills/spec/tools/runtime/codex/interactive-receiver.ts. Stop if unverified.",
    "Use only the selected package's native entry and exact request. Stop on refusal or mismatch. Preserve every project gate.",
    instruction,
  ].join("\n");
}
