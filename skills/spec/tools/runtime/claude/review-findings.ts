import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { Pickup } from "../codex/pickup-state";
import { localRunner } from "../codex/planning-publication-git";
import { saveReview, type ReviewRecord } from "../codex/review-commit";
import { coversRethinks, matchesReviewDecisions } from "../codex/review-entry-decisions";
import { reviewEvidence } from "../codex/review-evidence";
import { sessionKey } from "../identity";
import type { ReviewRequestWitness } from "./review-witness";
import { claudePublication, type ReviewDestination } from "./review-publication";
import type { ClaudePanel } from "./review-panel";

export interface ClaudeFindingsCheck {
  synthesis: ClaudeSynthesis;
  local?: { pickup: Pickup; reviewedAt: string; artifact: ReviewRecord; publishedAt?: string };
}

export interface ClaudeSynthesis {
  panel: ClaudePanel;
  questions: string[];
  decisions: string[];
  source: ReviewRequestWitness;
  artifact: ReviewRecord;
}

export type ReadClaudeSynthesis = (signal: AbortSignal, panel: ClaudePanel) => Promise<Result<ClaudeSynthesis>>;

const changed = { ok: false, reason: "Cannot verify the exact Claude findings and local decision. Preserve both checkouts." } as const;
const uncertain = { ok: false, reason: "Local review write uncertain. Inspect HEAD, the index and findings before retrying." } as const;

function valid({ panel, artifact: { path, text }, questions, decisions }: ClaudeSynthesis) {
  return questions.length === decisions.length && matchesReviewDecisions(text, decisions)
    && coversRethinks(panel.specialists, questions)
    && reviewEvidence(path, text, (role, file, agent, outcome) =>
      panel.specialists.some(s => s.role === role && s.path === file && s.agent === agent && s.verdict === outcome));
}

export async function prepareClaudeFindings(panel: ClaudePanel, current: (check: ClaudeFindingsCheck) => Promise<boolean>,
  read: ReadClaudeSynthesis, port: Runner, destination?: ReviewDestination) {
  try {
    const runner = localRunner(port);
    const signal = AbortSignal.timeout(10_000);
    const first = structuredClone(await read(signal, structuredClone(panel)));
    if (signal.aborted || !first.ok) return changed;
    const synthesis = first.value;
    const output = synthesis.source.output;
    if (!output || !isDeepStrictEqual(synthesis.panel, panel) || !valid(synthesis)) return changed;
    const { artifact } = synthesis;
    const { invitation, reviewer, firstTurn } = panel.receipt;
    const { cwd, spec, commit: head } = invitation.target;
    const { root, revision } = invitation.reviewer.installation;
    const pickup: Pickup = { schema: 2, mode: "review", cwd, spec, head, root, revision, original: cwd,
      outgoing: sessionKey(invitation.author), successor: reviewer.id, orientation: firstTurn, reviewTurn: firstTurn };
    const file = join("docs/specs", spec, artifact.path);
    const unused = () => !lstatSync(join(cwd, file), { throwIfNoEntry: false });
    if (!unused() || !await current({ synthesis }) || !unused()) return changed;
    let attempted = false;
    let publication: ReturnType<typeof claudePublication> | undefined;
    const preparePublication = async () => publication ? publication() : changed;
    async function commit() {
      if (attempted) return changed;
      try {
        if (!await current({ synthesis })) return changed;
        const result = await withWorkspaceLease(cwd, runner, async lease => {
          if (!await current({ synthesis }) || !unused() || !lease().ok || attempted) return changed;
          attempted = true;
          const saved = saveReview(pickup, runner, artifact, "claude");
          if (!saved.ok || !lease().ok) return uncertain;
          const local = { pickup, reviewedAt: saved.value, artifact };
          if (!await current({ synthesis, local }) || !lease().ok) return uncertain;
          return saved;
        });
        if (result.ok && destination) {
          const local = { pickup, reviewedAt: result.value, artifact };
          publication = claudePublication({ synthesis, local }, current, destination);
        }
        return attempted && !result.ok ? uncertain : result;
      } catch { return attempted ? uncertain : changed; }
    }
    return { ok: true, value: { kind: "pending-local-findings", commit, preparePublication } } as const;
  } catch { return changed; }
}
