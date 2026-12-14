import { validReviewEdits } from "./review-commit";
import { launchTitle } from "../../launch/title";
import { freshRoot } from "./interactive-port";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { createExclusive } from "../../claims/atomic-file";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import type { ResumeReview } from "./author-review-assignments";
import type { CycleStep, runAuthorReviewCycle } from "./author-review-cycle";
import { pendingPickup, pickupFile } from "./pickup-state";
import { briefAssignment, selectorPath, readSelector, assignmentCommand, assignmentPrompts, reviewContext } from "./review-assignment";
import type { PlanningLocation } from "./planning-host";
import type { ProbeRpc } from "./probe-rpc";

type Review = Omit<ResumeReview, "spec"> & { action: "review" };

function fields(value: unknown, ...allowed: string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).every(k => allowed.includes(k));
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(s => typeof s === "string");
}

function review(value: unknown): value is Review {
  if (!fields(value, "action", "slots", "attempted", "projectCouncil", "council", "synthesis") || value.action !== "review") return false;
  const { slots, attempted, projectCouncil, council, synthesis } = value;
  if (!Array.isArray(slots) || !slots.every(n => Number.isSafeInteger(n) && n >= 0)
    || (projectCouncil !== undefined && !strings(projectCouncil))
    || (attempted !== undefined && (!isRecord(attempted) || !Object.values(attempted).every(v => v === "sent" || v === "timeout")))) return false;
  if (council !== undefined && (!fields(council, "questions", "context") || !strings(council.questions)
    || (council.context !== undefined && !reviewContext(council.context)))) return false;
  if (synthesis === undefined) return true;
  if (!fields(synthesis, "questions", "commit") || !strings(synthesis.questions)) return false;
  const { commit } = synthesis;
  return commit === undefined || (fields(commit, "path", "text", "edits") && typeof commit.path === "string" && typeof commit.text === "string"
    && (commit.edits === undefined || validReviewEdits(commit.edits)));
}

export function reviewStep({ cwd, legacyProjectDir, spec }: PlanningLocation, input: unknown): CycleStep | undefined {
  if (!review(input)) return;
  const pickup = pendingPickup(pickupFile(cwd, systemRunner));
  if (pickup?.mode === "review" && pickup.reviewTurn && pickup.original === legacyProjectDir && pickup.spec === spec && pickup.cwd === cwd) return { ...input, spec };
}

export function deliverReview(result: Awaited<ReturnType<typeof runAuthorReviewCycle>> | undefined, input: unknown) {
  if (result?.kind !== "delegate") return result;
  if (!review(input)) return;
  const cwd = realpathSync(process.cwd());
  const pickup = pendingPickup(pickupFile(cwd, systemRunner));
  if (pickup?.mode !== "review" || pickup.cwd !== cwd || pickup.successor !== process.env.CODEX_THREAD_ID) return;
  const selection = { projectCouncil: input.projectCouncil, context: input.council?.context };
  const prompts = assignmentPrompts(pickup, selection);
  for (const task of result.tasks) {
    if (task.message !== prompts.get(task.task_name)) return;
    const brief = briefAssignment(assignmentCommand(pickup, task.task_name, selection));
    const file = pickupFile(cwd, systemRunner);
    createExclusive(selectorPath(file, brief.token), brief.encoded, crypto.randomUUID());
    if (readSelector(file, brief.token) !== brief.encoded) return;
    task.message = [
      "Private read-only review. No edits, delegation or launch. Stay in the current checkout.",
      "As your first tool call run exactly the following command once with exec_command, login=false, max_output_tokens=20000.",
      brief.command,
      "The first line is metadata. Follow the complete assignment below it. Stop on failure, truncation or mismatch.",
      "Keep your report in this turn's final answer.",
    ].join("\n");
  }
  return result;
}

export function encodeReceiver(args: readonly string[]) {
  return Buffer.from(JSON.stringify(args)).toString("base64url");
}

export function receiverArgs(token: string): string[] | undefined {
  const args = parseJson(Buffer.from(token, "base64url").toString());
  if (Array.isArray(args) && args.length === 5 && args.every(arg => typeof arg === "string")
    && encodeReceiver(args) === token) return args;
}

export function reviewConnection(rpc: ProbeRpc, args: readonly string[], cwd: string, sending: (receiver?: string) => boolean): ProbeRpc {
  const denied = { ok: false, reason: "Review handoff changed. Preserve the current reservation." } as const;
  let closed = false;
  return {
    close() { closed = true; rpc.close(); },
    async request(method, params) {
      if (closed) return denied;
      if (method !== "thread/start" && method !== "turn/start") return rpc.request(method, params);
      if (method === "turn/start") {
        const { threadId } = params;
        if (typeof threadId !== "string" || Object.keys(params).length !== 2 || !args[4]) return denied;
        const read = await rpc.request("thread/read", { threadId, includeTurns: true });
        const root = read.ok ? freshRoot(read.value, cwd) : undefined;
        if (closed || !root || root.ref.id !== threadId || root.name !== launchTitle(args[4], "review") || !sending(threadId)) return denied;
        return rpc.request(method, params);
      }
      if (params.cwd !== cwd || Object.keys(params).length !== 1 || !sending()) return Promise.resolve(denied);
      const entry = join(import.meta.dir, "planning-request.ts");
      const command = [Bun.$.escape(process.execPath), Bun.$.escape(entry), "--receiver", encodeReceiver(args)].join(" ");
      const developerInstructions = [
        "Private independent local review. The original author must finish the invitation turn and remain idle.",
        "Check the supplied cwd, commit, selected skill path and installed revision. Use codex.ts only for --assets.",
        "Use this exact private command from the reserved checkout for every review step, with JSON on stdin.",
        command,
        "Start with action review and slots set to an array containing the actual available capacity. Read planning-request.ts --help first.",
        "Follow the native council and all five specialist assignments. Preserve all decisions and partial evidence.",
        pendingPickup(pickupFile(cwd, systemRunner))?.publishedPlan
          ? "After committed, use publish-review as described in --help. Deliver only the agreed review under the original docs policy."
          : "Stop on refusal or uncertainty. No substitute, publication, implementation or other launches.",
      ].join("\n");
      return rpc.request(method, { cwd, developerInstructions });
    },
  };
}
