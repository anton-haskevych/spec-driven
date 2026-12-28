import { documentsAt } from "../mainline/main-documents";
import { commitChanges } from "../publish/commit-onto";
import { pinDefault } from "../publish/snapshot";
import type { FileEdit } from "./apply-edits";
import type { Git } from "./git";
import { awaitDestination, type DestinationTurn } from "../publish/destination-turn";
import type { CommittedDocs } from "./spec-docs";
import { landOnRef, type FileChange, type RefEdit, type RefPort, type Tip } from "./land-on-ref";
import { leasePushRun, NETWORK, rejectionReason, reply } from "./remote-push";

// `plan` gets the documents at the freshly fetched tip, not the checkout. A write names one file as they do, relative to
// the project, or several that land in one commit.
export type MainEditPlan<T> =
  | ({ kind: "write"; message: string; landed: T } & (FileEdit | { files: readonly FileEdit[]; removes?: readonly string[] }))
  | { kind: "unchanged" | "refused"; reason: string };

// `refused`: the edit itself can't apply; `unchanged`: the tip already says it; `failed`: git or origin said no.
export type MainLanding<T> =
  | { kind: "landed"; sha: string; landed: T }
  | { kind: "unchanged" | "refused" | "failed"; reason: string; unconfirmed?: true };

type MainPlanner<T> = (docs: CommittedDocs) => MainEditPlan<T> | Promise<MainEditPlan<T>>;

type Stop = Exclude<MainLanding<never>, { kind: "landed" }>;

// A scratch index: the session's checkout and index stay untouched.
export async function landOnMain<T>(git: Git, branch: string, plan: MainPlanner<T>): Promise<MainLanding<T>> {
  let turn: DestinationTurn | undefined;
  try {
    turn = await awaitDestination(git, branch);
    const port = branchPort(git, branch, turn);
    const landing = await landOnRef<T, Stop>(port, (tip) => planAt(git, tip, plan), { name: branch });
    if (landing.kind === "stopped") return landing.outcome;
    if (landing.kind === "offline") return { kind: "failed", reason: landing.reason, unconfirmed: true };
    return landing;
  } catch (error) {
    return { kind: "failed", reason: error instanceof Error ? error.message : "cannot publish to " + branch };
  } finally { turn?.release(); }
}

function branchPort(git: Git, branch: string, turn: DestinationTurn): RefPort {
  const ref = `refs/heads/${branch}`;
  return {
    fetchTip: () => {
      const tip = pinDefault(git, branch, NETWORK);
      return tip.ok ? { kind: "at", sha: tip.value } : { kind: "failed", reason: `can't read origin/${branch}: ${tip.reason}; nothing written` };
    },
    commit: (base, changes, message) => commitChanges(git, base, changes, message),
    push: (commit, lease) => {
      turn.check();
      const result = leasePushRun(git, ref, lease.kind === "at" ? lease.sha : "", `${commit}:${ref}`);
      const outcome = reply(result, ref);
      if (outcome === "race") return { kind: "refused" };
      if (outcome === "rejected") return { kind: "failed", reason: `push to ${branch} refused: ${rejectionReason(result, ref)}` };
      const uncertain = { kind: "offline" as const, reason: `publication unconfirmed for ${commit} on origin/${branch}` };
      try {
        if (outcome === "unknown") {
          const tip = pinDefault(git, branch);
          if (!tip.ok || (tip.value !== commit && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip.value]).code !== 0)) return uncertain;
        }
        turn.check();
      } catch { return uncertain; }
      return { kind: "pushed" };
    },
  };
}

async function planAt<T>(git: Git, tip: Tip, plan: MainPlanner<T>): Promise<RefEdit<T, Stop>> {
  if (tip.kind !== "at") return { kind: "stop", outcome: { kind: "failed", reason: "the default branch has no commits on origin; nothing written" } };
  const docs = documentsAt(git, tip.sha);
  if (!docs.ok) return { kind: "stop", outcome: { kind: "failed", reason: docs.reason } };
  const edit = await plan(docs.value);
  if (edit.kind !== "write") return { kind: "stop", outcome: edit };
  const files = "files" in edit ? edit.files : [edit];
  const changes: FileChange[] = files.map(({ file, text }) => ({ path: docs.value.prefix + file, text }));
  if ("files" in edit) for (const file of edit.removes ?? []) changes.push({ path: docs.value.prefix + file, text: undefined });
  return { kind: "commit", changes, message: edit.message, landed: edit.landed };
}
