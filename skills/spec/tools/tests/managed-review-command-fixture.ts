import { managedAssignmentCommand } from "../runtime/codex/managed-review-assignment";
import { ManagedReviewBinding } from "../runtime/codex/managed-review-binding";
import type { composeManagedReview } from "../runtime/codex/managed-review-compose";
import type { ReviewContext } from "../runtime/codex/review-panel-prompts";
import { message, type panelForPickup } from "./codex-reviewer-receipts-fixture";

export async function commandHistory(f: ReturnType<typeof panelForPickup>, assignments: Map<string, string>,
  inputs: Parameters<typeof composeManagedReview>[1], context: ReviewContext) {
  const { pickup, owner } = f.panel;
  const parent = f.rows.get(owner.id)!;
  const turnId = parent[0]!.turnId;
  const binding = await ManagedReviewBinding.read(pickup.spec, inputs);
  if (!binding) throw Error("Missing managed invitation");
  for (const [role, child] of assignments) {
    const seat = role.replaceAll("-", "_");
    for (const kind of ["started", "completed"]) {
      parent.push({ turnId, item: { id: kind + child, type: "subAgentActivity", kind,
        agentThreadId: child, agentPath: "/root/" + seat } });
    }
    const first = f.rows.get(child)![0]!;
    const content = first.item.content;
    if (!Array.isArray(content) || typeof content[0]?.text !== "string") throw Error("Missing assignment");
    first.item = { type: "commandExecution", id: "read-" + child, cwd: pickup.cwd,
      command: managedAssignmentCommand(binding, seat, { context }, content[0].text), status: "completed", exitCode: 0,
      aggregatedOutput: JSON.stringify({ pickup, seat, child }) + "\n" + content[0].text };
  }
  parent.push({ turnId, item: message("Review complete.") });
}
