import { lstatSync, mkdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { inspectCandidate } from "./candidate";
import { assignmentDirectory, invitationKey, managedAssignmentCommand } from "./managed-review-assignment";
import { ManagedReviewBinding, reviewToken } from "./managed-review-binding";
import { currentRecipient, type ManagedReviewResultAuthority } from "./managed-review-result";
import { assignmentBase } from "./managed-review-result-git";
import { managedReviewRpc } from "./managed-review-result-panel";
import { brief } from "./pickup-native";
import { pickupFile } from "./pickup-state";
import { localRunner } from "./planning-publication-git";
import { assignmentOutput, assignmentPrompts, reviewContext, type Selection } from "./review-assignment";
import { completeItems, type Delivery } from "./review-delivery";
import { reviewerKey } from "./review-evidence";
import { history, requireEvidence } from "./review-history";
import { independentReview } from "./reviewer-receipts";
import type { ReviewerReads } from "./reviewer-receipts-native";

type Authority = Omit<ManagedReviewResultAuthority, "panel" | "publication">;
export type LiveAssignment = { id: string; matches(delivery: Delivery): boolean };

async function activeReviewer(binding: ManagedReviewBinding, reads: ReviewerReads, assignment?: { child: string; seat: string; command: string }) {
  const { pickup, owner, author } = binding.scope;
  const rpc = managedReviewRpc(reads);
  const turns = await history(rpc, pickup, owner.id, "owner");
  const current = turns.at(-1)!;
  requireEvidence(turns[0] && turns[0].id === pickup.orientation && turns[0].input === brief(pickup)
    && current.final === undefined && turns.length <= 2);
  for (const turn of turns) await completeItems(rpc, owner.id, turn);
  if (!assignment) return;
  const { child, seat, command } = assignment;
  requireEvidence(reviewToken(child) && ![author.id, pickup.outgoing, owner.id].map(reviewerKey).includes(reviewerKey(child))
    && (turns.length === 1 || !seat.startsWith("council_")));
  const path = "/root/" + seat;
  const matches = turns.flatMap(turn => turn.items.filter(item => item.type === "subAgentActivity"
    && (item.agentThreadId === child || item.agentPath === path)));
  const [start] = matches;
  requireEvidence(matches.length === 1 && start && current.items.includes(start) && start.kind === "started"
    && start.agentThreadId === child && start.agentPath === path);
  const [turn] = await history(rpc, pickup, child, "delivery");
  requireEvidence(turn && turn.status === "inProgress" && turn.final === undefined);
  await completeItems(rpc, child, turn);
  const actions = turn.items.filter(item => item.type !== "agentMessage");
  const [first] = actions;
  requireEvidence(actions.length === 1 && first?.type === "commandExecution"
    && (first.source === undefined || first.source === "agent" || first.source === "unifiedExecStartup")
    && first.status === "inProgress" && first.cwd === pickup.cwd
    && (first.command === command || first.command === "/bin/zsh -c '" + command + "'"));
  return {
    id: child,
    matches: (delivery: Delivery) => delivery.seat === seat && delivery.ownerTurn === current.id
      && delivery.started === start.id && delivery.turn === turn.id && delivery.first === turn.items[0]?.id
      && delivery.commandId === first.id && delivery.command === first.command,
  };
}

// The controller retains both authority readers. A command selects one seat;
// it cannot supply an invitation, a native transcript or a prompt.
export async function openManagedAssignments(spec: string, authority: Authority, selection: Selection) {
  const binding = await ManagedReviewBinding.read(spec, authority);
  requireEvidence(binding && independentReview(binding.scope, binding));
  const { pickup } = binding.scope;
  const { confirmation } = binding;
  const { publication, reviewer } = confirmation.invitation.scope;
  const selected = structuredClone(selection);
  requireEvidence((selected.context === undefined || reviewContext(selected.context))
    && (selected.projectCouncil === undefined || (Array.isArray(selected.projectCouncil)
      && selected.projectCouncil.every(value => typeof value === "string"))));
  const runner = localRunner(authority.runner);
  async function current(child?: string) {
    const plans = await currentRecipient(authority, confirmation, { child });
    const assets = inspectCandidate(pickup.root);
    requireEvidence(plans && !lstatSync(pickupFile(pickup.cwd, runner), { throwIfNoEntry: false })
      && assets.ok && assets.value.root === pickup.root && assets.value.revision === pickup.revision
      && assets.value.version === reviewer.installation.version && isDeepStrictEqual(selection, selected)
      && assignmentBase(publication, pickup, plans, runner)
      && isDeepStrictEqual((await ManagedReviewBinding.read(spec, authority))?.confirmation, confirmation));
    return assets.value;
  }
  await current();
  await activeReviewer(binding, authority.reads);
  const jobs = [...assignmentPrompts(pickup, selected)]
    .filter(([seat]) => seat.startsWith("council_") === !selected.context)
    .map(([seat, prompt]) => ({ seat, prompt, command: managedAssignmentCommand(binding, seat, selected, prompt) }));
  const used = new Map<string, LiveAssignment>();
  const dir = assignmentDirectory(invitationKey(binding));
  const unix = join(dir, "rpc");
  mkdirSync(dir, { mode: 0o700 });
  function cleanup() {
    if (lstatSync(unix, { throwIfNoEntry: false })?.isSocket()) unlinkSync(unix);
    rmdirSync(dir);
  }
  try {
    const server = Bun.serve({ unix, maxRequestBodySize: 16_384,
      async fetch(req) {
        try {
          requireEvidence(req.method === "POST");
          const request: unknown = await req.json();
          requireEvidence(isRecord(request) && typeof request.child === "string");
          const { child } = request;
          const job = jobs.find(j => j.command === request.command);
          requireEvidence(job && request.cwd === pickup.cwd && !used.has(job.seat));
          const assigned = await activeReviewer(binding, authority.reads, { child, ...job });
          requireEvidence(assigned && isDeepStrictEqual(request.assets, await current(child))
            && assignmentPrompts(pickup, selected).get(job.seat) === job.prompt && !used.has(job.seat));
          const output = assignmentOutput(pickup, job.seat, child, job.prompt);
          used.set(job.seat, assigned);
          return new Response(output);
        } catch { return new Response(null, { status: 403 }); }
      },
    });
    return {
      delivered: (seat: string) => used.get(seat),
      tasks: jobs.map(({ seat, command }) => ({ task_name: seat, fork_turns: "none" as const, command })),
      async close() { await server.stop(true); cleanup(); },
    };
  } catch (error) { cleanup(); throw error; }
}
