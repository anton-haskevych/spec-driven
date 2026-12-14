import { isDeepStrictEqual } from "node:util";
import { openManagedAssignments, type LiveAssignment } from "../runtime/codex/managed-review-assignments";
import { ManagedReviewBinding } from "../runtime/codex/managed-review-binding";
import { composeManagedReview } from "../runtime/codex/managed-review-compose";
import { currentRecipient } from "../runtime/codex/managed-review-result";
import { assignmentBase } from "../runtime/codex/managed-review-result-git";
import { managedReviewRpc } from "../runtime/codex/managed-review-result-panel";
import { reviewContext, type Selection } from "../runtime/codex/review-assignment";
import { readCouncilDelivery, readDelivery, type Delivery } from "../runtime/codex/review-delivery";
import { reviewerKey } from "../runtime/codex/review-evidence";
import { requireEvidence } from "../runtime/codex/review-history";
import type { ReviewPanelPorts } from "../runtime/codex/review-panel";
import { ProofRefusal } from "./installed-file-proof-catalogs";

type Authority = Parameters<typeof composeManagedReview>[1];
type Service = Awaited<ReturnType<typeof openManagedAssignments>>;
type Task = Service["tasks"][number] & { message: string };
type Report = { role: string; text: string };
type Stage = Parameters<ReviewPanelPorts["capacity"]>[0];

export interface ReviewController extends Pick<ReviewPanelPorts, "projectCouncil" | "capacity" | "synthesize"> {
  // Forward these exact commands only to the selected reviewer. Wait for
  // the batch's completed children. Keep the reviewer active through council.
  assign(stage: Stage, tasks: Task[]): Promise<void>;
  verifyCouncil(reports: Report[]): ReturnType<ReviewPanelPorts["verifyCouncilAndApply"]>;
  // Wait for the reviewer to finish and its delegates to leave the live set.
  // No reported result or caller-supplied ID substitutes for native reads.
  waitForIdle(): Promise<void>;
}

export async function pendingReview(spec: string, authority: Authority, controller: ReviewController) {
  const binding = await ManagedReviewBinding.read(spec, authority);
  requireEvidence(binding);
  const { pickup } = binding.scope;
  const projectCouncil = controller.projectCouncil && [...controller.projectCouncil];
  const capacity: { stage: Stage; slots: number }[] = [];
  const assignments = new Map<string, LiveAssignment & { delivery?: Delivery }>();
  const children = new Set<string>();

  async function assign(stage: Stage, selection: Selection) {
    const service = await openManagedAssignments(spec, authority, selection);
    try {
      const tasks = service.tasks.slice();
      while (tasks.length) {
        const slots = await controller.capacity(stage);
        if (!slots || !Number.isSafeInteger(slots) || slots < 1)
          throw new ProofRefusal("No verified delegate capacity. Preserve the remaining lenses.");
        capacity.push({ stage, slots });
        const batch = tasks.splice(0, slots);
        await controller.assign(stage, batch.map(task => ({
          ...task,
          message: "In " + pickup.cwd + " run exactly this command as your first action. Stop on failure. "
            + "Follow only the returned read-only assignment and give one final report.\n" + task.command,
        })));
        for (const { task_name } of batch) {
          const assigned = service.delivered(task_name);
          requireEvidence(assigned && !children.has(reviewerKey(assigned.id)));
          children.add(reviewerKey(assigned.id));
          assignments.set(task_name, assigned);
        }
        requireEvidence(tasks.every(task => !service.delivered(task.task_name)));
      }
    } finally { await service.close(); }
  }

  await assign("council", { projectCouncil });
  const rpc = managedReviewRpc(authority.reads);
  const reports: Report[] = [];
  for (const [seat, assignment] of assignments) {
    const delivery = await readCouncilDelivery(rpc, binding, assignment.id, { projectCouncil });
    requireEvidence(assignment.matches(delivery));
    assignment.delivery = delivery;
    reports.push({ role: seat.replaceAll("_", "-"), text: delivery.text });
  }
  const plans = await currentRecipient(authority, binding.confirmation, {});
  requireEvidence(plans && assignmentBase(binding.confirmation.invitation.scope.publication, pickup, plans, authority.runner)
    && isDeepStrictEqual((await ManagedReviewBinding.read(spec, authority))?.confirmation, binding.confirmation));
  const checked = structuredClone(await controller.verifyCouncil(structuredClone(reports)));
  if (!checked.ok) throw new ProofRefusal(checked.reason);
  requireEvidence(reviewContext(checked.value));
  await assign("specialists", { projectCouncil, context: checked.value });
  await controller.waitForIdle();

  // Replay the actual batches. Native delivery, reports and reviewer identity
  // must still agree after completion before the controller can draft findings.
  const result = await composeManagedReview(spec, authority, {
    projectCouncil,
    async capacity(stage) {
      const batch = capacity.shift();
      return batch?.stage === stage ? batch.slots : null;
    },
    async assignment({ task_name }) {
      const assignment = assignments.get(task_name);
      requireEvidence(assignment);
      const delivery = assignment.delivery ?? await readDelivery(rpc, binding, assignment.id, { projectCouncil, context: checked.value });
      requireEvidence(assignment.matches(delivery));
      return { id: assignment.id, delivery };
    },
    async verifyCouncilAndApply(snapshot) {
      requireEvidence(isDeepStrictEqual(snapshot.reports, reports));
      return checked;
    },
    async synthesize(snapshot) {
      requireEvidence(!capacity.length && snapshot.seats.length === assignments.size);
      return controller.synthesize(snapshot);
    },
  });
  if (!result.ok) throw new ProofRefusal(result.reason);
  requireEvidence(result.value.reports.every(report => report.delivery));
  return { kind: "pending-findings", receipt: result.value } as const;
}
