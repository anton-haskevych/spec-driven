import { join } from "node:path";
import type { ExecuteJob, PhaseWork } from "./execute-job";
import { wholeGuide, type PhaseWorkflow } from "./overview";
import { savePack } from "./worker-result";

const PROCEDURES: Record<PhaseWork, readonly string[]> = {
  code: ["references/start-phase.md", "execute.md"],
  evidence: ["references/start-phase.md", "references/without-code.md"],
  "merge-back": ["references/merge-back.md"],
  correction: ["references/review-correction.md"],
  handoff: [],
};

const JOB: Record<PhaseWork, string> = {
  code: "build the phase", evidence: "work without code", "merge-back": "only the merge back", correction: "only the corrections a review asks for",
  handoff: "only the handoff of a finished phase",
};

const RESULT_ELSEWHERE = "The pack of this phase is not shown here. It is in the saved result named at the top.";

export function procedureFiles({ assigned, work }: ExecuteJob): string[] {
  return [...assigned ? ["references/worker.md"] : [], ...PROCEDURES[work]];
}

interface Delivery {
  // Stands before the command's answer.
  front: string;
  // Replaces the pack in that answer.
  pack?: string;
}

// The procedure is always whole. A pack that doesn't fit beside it stays in a file.
export function deliverExecution(skill: string, { job, pack, saved }: PhaseWorkflow, { room = Infinity, host }: { room?: number; host?: string } = {}): Delivery {
  const files = procedureFiles(job).map(file => join(skill, file));
  const blocks = files.map(wholeGuide);
  const render = (header: string | undefined, how: string) => [header, `Job: ${JOB[job.work]}, ${job.assigned ? "assigned by a crew. Hand back to its overseer" : "started directly"}.`,
    `${how} The procedure stands in one \`<procedure>\` block for each of these files:\n${files.map(file => `- ${file}`).join("\n")}
Resolve a link from the file its block names. If a notice says that this answer was cut, or a block is incomplete, read those files whole before you act. A cut in the middle leaves every tag in place.`,
    host, ...blocks].filter(Boolean).join("\n\n");
  const front = render(saved?.header, saved ? "The pack follows the procedure. Recover a cut in it from the saved result, never by running the request again."
    : "The pack follows the procedure. If it was cut, recover the whole answer from where the host saved it or check each source it names. Stop when the target stays uncertain.");
  if (front.length + pack.length <= room) return { front };
  const file = saved ?? savePack(pack);
  return { front: render(file.header, "The pack was too long to stand here. Read the saved result whole before anything else. Its stops win over the procedure."), pack: RESULT_ELSEWHERE };
}
