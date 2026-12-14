import { realpathSync } from "node:fs";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Runner } from "../../core/run";
import { preparePublication } from "../../publish/managed-handoff";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { findingsAssignment } from "../codex/claude-findings-pickup";
import { reviewAttempt } from "../../publish/review-attempt";
import { localRunner } from "../codex/planning-publication-git";
import { pushReview, reviewSnapshotMatches } from "../codex/review-publication-git";
import type { ClaudeFindingsCheck } from "./review-findings";

export interface ReviewDestination {
  origin: string;
  runner: Runner;
}

type Confirmed = Required<Pick<ClaudeFindingsCheck, "synthesis" | "local">>;
const changed = { ok: false, reason: "Verify the original findings, review scope and file origin." } as const;
const uncertain = { ok: false, reason: "Review publication uncertain. Inspect the exact snapshot without resending." } as const;

// Only the successful local commit supplies this closure. Keep the witness
// and the original author alive through the separate send and inspection.
export function claudePublication(confirmed: Confirmed, current: (check: ClaudeFindingsCheck) => Promise<boolean>,
  port: ReviewDestination) {
  const { synthesis, local } = confirmed;
  const { reviewedAt, artifact, pickup: { cwd, spec, head } } = local;
  const { branch: defaultBranch } = synthesis.panel.receipt.invitation.target;
  const { origin } = port;
  const runner = localRunner(port.runner);
  const git = gitAt(cwd, runner);
  const specDir = "docs/specs/" + spec + "/";
  const file = specDir + artifact.path;
  const destination = "refs/heads/" + defaultBranch;
  const matches = (sha: string) => reviewSnapshotMatches(git, { head, main: head }, reviewedAt, sha);
  function pinned() {
    const url = git.out(["remote", "get-url", "--all", "origin"]);
    return url.ok && origin.startsWith("/") && realpathSync(url.value) === origin;
  }

  let prepared = false;
  return async function prepare() {
    try {
      return await withWorkspaceLease(cwd, runner, async lease => {
        if (prepared || !await current(confirmed) || !lease().ok || !pinned()) return changed;
        // A symbolic tracking ref could redirect the scoped fetch into another branch.
        if (git.run(["symbolic-ref", "-q", "--no-recurse", "refs/remotes/origin/" + defaultBranch]).code !== 1) return changed;
        const snapshot = preparePublication(git, { spec, specDir, defaultBranch, docs: "main", board: false, handoffFiles: [file, ...artifact.edits?.map(e => specDir + e.path) ?? []] });
        if (!snapshot.ok || snapshot.value.main !== head) return changed;
        const publishedAt = snapshot.value.publish;
        if (!publishedAt || !fullCommit(publishedAt) || !matches(publishedAt)
          || !await current(confirmed) || !lease().ok || !pinned()) return changed;
        prepared = true;
        return { ok: true, value: proposal(publishedAt) };
      });
    } catch { return changed; }
  };

  function proposal(publishedAt: string) {
    const common = gitCommonDir(git);
    if (!common.ok) throw Error("Cannot verify review checkout");
    const attempt = reviewAttempt(common.value, reviewedAt, [confirmed, origin, destination, publishedAt]);
    let assign: ReturnType<typeof findingsAssignment> | undefined;

    async function receive() {
      try {
        if (!attempt.matches()) return changed;
        const check = { ...confirmed, local: { ...local, publishedAt } };
        const receipt = await withWorkspaceLease(cwd, runner, async lease => {
          if (!await current(check) || !pinned() || !attempt.matches() || !lease().ok) return changed;
          const { reviewer, invitation: { author } } = synthesis.panel.receipt;
          return { ok: true, value: structuredClone({ kind: "findings" as const, author, reviewer, spec, head,
            reviewedAt, publishedAt, destination, artifact }) };
        });
        if (!receipt.ok) return receipt;
        const key = claimOriginKey(git);
        if (!key.ok || !key.value) return changed;
        assign ??= findingsAssignment(synthesis.panel, artifact, publishedAt, key.value, pinned);
        return { ...receipt, assign };
      } catch { return changed; }
    }

    async function send() {
      let attempted = false;
      try {
        const result = await withWorkspaceLease(cwd, runner, async lease => {
          if (!await current(confirmed) || !pinned() || !matches(publishedAt) || !lease().ok || !attempt.begin())
            return changed;
          attempted = true;
          if (!pushReview(git, origin, destination, head, publishedAt) || !lease().ok
            || !await current({ ...confirmed, local: { ...local, publishedAt } }) || !attempt.matches() || !lease().ok) return uncertain;
          return { ok: true, value: publishedAt };
        });
        return attempted && !result.ok ? uncertain : result;
      } catch { return attempted ? uncertain : changed; }
    }
    return { publishedAt, send, receive };
  }
}
