import { isDeepStrictEqual } from "node:util";
import type { ClaudeReviewPlan } from "../codex/managed-claude-review";
import { reviewContext } from "../codex/review-assignment";
import { reviewerKey } from "../codex/review-evidence";
import { requireEvidence } from "../codex/review-history";
import { reviewerPrompt, reviewPrompts, type ReviewContext } from "../codex/review-panel-prompts";
import { verdict } from "../codex/reviewer-receipts-native";
import { sessionKey } from "../identity";
import type { SessionRef } from "../sessions";
import type { ClaudeAgentCall } from "./review-calls";
import type { prepareClaudeFindings, ClaudeFindingsCheck } from "./review-findings";

type Report = { role: string; tool: string; agent: string; text: string };
export interface ClaudePanel {
  kind: "read-only-panel";
  receipt: Receipt;
  assignmentDigest: string;
  council: Report[];
  specialists: (Report & { path: string; verdict: ReturnType<typeof verdict> })[];
}

interface Receipt {
  kind: "received";
  attempt: string;
  invitation: ClaudeReviewPlan;
  reviewer: SessionRef;
  firstTurn: string;
  promptId: string;
}

function assignment(description: string, prompt: string) {
  return { description, prompt, run_in_background: false } as const;
}

type Task = ReturnType<typeof assignment>;
const unavailable = { ok: false, reason: "Cannot verify the active Claude review. Preserve both checkouts." } as const;

function reports(tasks: Task[], calls: ClaudeAgentCall[], excluded: string[]) {
  const used = new Set(excluded.map(reviewerKey));
  const gaps: string[] = [];
  const message = calls[0]?.message;
  const rows = tasks.flatMap(task => {
    const matches = calls.filter(c => isDeepStrictEqual(c.input, task));
    const [call] = matches;
    if (matches.length !== 1 || !call?.report || call.message !== message || used.has(reviewerKey(call.report.agent))) {
      gaps.push(task.description);
      return [];
    }
    const { agent, text } = call.report;
    used.add(reviewerKey(agent));
    return [{ role: task.description, tool: call.id, agent, text }];
  });
  if (gaps.length) return { ok: false, reason: "Missing or mismatched Claude reports for " + gaps.join(", ") + "." } as const;
  if (tasks.length !== calls.length) return unavailable;
  return { ok: true, value: rows } as const;
}

type Prepare = (panel: ClaudePanel, current: (check: ClaudeFindingsCheck) => Promise<boolean>) => ReturnType<typeof prepareClaudeFindings>;

export function claudeReviewPanel(receipt: Receipt, read: (check?: ClaudeFindingsCheck) => Promise<ClaudeAgentCall[] | undefined>,
  projectCouncil?: readonly string[], findings?: Prepare) {
  const { invitation, reviewer, firstTurn } = receipt;
  const { spec, cwd, commit: head } = invitation.target;
  const { root, revision } = invitation.reviewer.installation;
  const scope = { spec, cwd, head, root, revision, outgoing: sessionKey(invitation.author), successor: reviewer.id, orientation: firstTurn };
  const chosen = structuredClone(projectCouncil);
  const prompts = () => reviewPrompts(scope, chosen, "claude");
  const council = () => prompts().council.map(job => assignment(job.role, job.instructions));
  const tasks = council();
  const excluded = [reviewer.id, invitation.author.id];

  let observed: ClaudeAgentCall[] = [];
  async function observe(check?: ClaudeFindingsCheck) {
    const calls = await read(check);
    if (!calls || !observed.every((prior, i) => {
      const next = calls[i];
      if (!next) return false;
      if (prior.report) return isDeepStrictEqual(prior, next);
      const { report, ...assignment } = next;
      return isDeepStrictEqual(prior, assignment);
    })) return;
    observed = structuredClone(calls);
    return observed;
  }

  function specialists(first: ClaudeAgentCall[], input: ReviewContext) {
    const context = structuredClone(input);
    requireEvidence(reviewContext(context));
    const selected = () => prompts().specialists(context).map(({ seat, instructions }) =>
      ({ path: seat.path, task: assignment(seat.role, reviewerPrompt(scope, seat, instructions)) }));
    const selection = selected();
    const jobs = selection.map(job => job.task);
    const unchanged = () => isDeepStrictEqual(tasks, council()) && isDeepStrictEqual(selection, selected());
    async function readPanel() {
      try {
        const all = await observe();
        if (!all || !isDeepStrictEqual(first, all.slice(0, first.length)) || !unchanged()
          || all[first.length]?.message === first[0]?.message) return unavailable;
        const members = reports(tasks, first, excluded);
        if (!members.ok) return members;
        const results = reports(jobs, all.slice(first.length), [...excluded, ...members.value.map(row => row.agent)]);
        if (!results.ok) return results;
        const specialists = results.value.map((row, i) => ({ ...row, path: selection[i]!.path, verdict: verdict(row.text) }));
        const assignmentDigest = Bun.CryptoHasher.hash("sha256", JSON.stringify(all), "hex");
        const evidence: ClaudePanel = { kind: "read-only-panel", receipt, assignmentDigest, council: members.value, specialists };
        const current = async (check: ClaudeFindingsCheck) => isDeepStrictEqual(all, await observe(check)) && unchanged();
        const prepare = async () => findings ? findings(evidence, current) : unavailable;
        return { ok: true, value: structuredClone(evidence), prepare } as const;
      } catch { return unavailable; }
    }
    return { tasks: structuredClone(jobs), readPanel };
  }

  async function readCouncil() {
    try {
      const first = await observe();
      if (!first || !isDeepStrictEqual(tasks, council())) return unavailable;
      const members = reports(tasks, first, excluded);
      if (!members.ok) return members;
      return { ...members, specialists: (context: ReviewContext) => specialists(first, context) };
    } catch { return unavailable; }
  }
  return { tasks: structuredClone(tasks), readCouncil };
}
