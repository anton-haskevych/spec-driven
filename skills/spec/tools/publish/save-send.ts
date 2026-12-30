import { pinProposal } from "./doc-pins";
import { fullCommit } from "../core/commit";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK, NOTHING_ELSE, PUSH_WITH_HOOKS, reply } from "../core/remote-push";
import type { Proposal, Save } from "./save-attempt";
import { checkOnlyDocs, requireValue } from "./save-scope";
import { pinDefault } from "./snapshot";

export function advertised(git: Git, branch: string) {
  const ref = "refs/heads/" + branch;
  const row = requireValue(networkGit(git).out(["ls-remote", "--refs", "origin", ref], NETWORK));
  if (!row) return "";
  const tip = row.split("\t")[0]!;
  if (!fullCommit(tip) || row !== tip + "\t" + ref) throw Error("cannot verify origin/" + branch);
  return tip;
}

export function containsCommit(git: Git, commit: string, base: string) {
  return git.run(["--no-replace-objects", "merge-base", "--is-ancestor", base, commit]).code === 0;
}

function credit(save: Save, { step, documents, commit }: Proposal) {
  if (documents) {
    const { source, base, paths, bases, scope } = documents;
    save.state.receipt = { source, base, paths, bases, origin: scope.origin, landed: commit, requestId: documents.requestId };
  }
  save.state.accepted = step;
  delete save.state.pending;
  save.record();
}

// What became of a push without an answer. "never arrived": origin doesn't have it, so it may go out again. When the first
// one comes late after all, its lease lets it through only onto what origin had then.
export function reconcile(save: Save): "settled" | "never arrived" {
  const { pending } = save.state;
  if (!pending) return "settled";
  const { branch, commit, paths, documents, expected } = pending;
  if (documents && documents.scope.origin !== save.scope.origin) throw Error("publication destination changed");
  const short = commit.slice(0, 7);
  const unknown = "publication unconfirmed for " + short + " on origin/" + branch + ". Preserve the attempt. Do not resend.";
  save.check();
  const read = pinDefault(save.git, branch, NETWORK);
  const ancestry = read.ok ? save.git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, read.value]).code : undefined;
  const onOriginalHistory = () => read.ok && expected && (read.value === expected || containsCommit(save.git, read.value, expected));
  if ((ancestry === 1 && onOriginalHistory()) || (!read.ok && read.absent && !expected)) {
    save.check();
    delete save.state.pending;
    save.record();
    return "never arrived";
  }
  if (!read.ok || ancestry !== 0) throw Error(unknown);
  const diff = paths.length && read.value !== commit
    ? save.git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", commit, read.value, "--", ...paths]).code : 0;
  if (diff !== 0 && diff !== 1) throw Error(unknown + " Current contents unavailable.");
  save.check();
  const outcome = diff === 1 ? "newer edits superseded the saved content" : "saved content still current";
  save.state.warnings.push("Verified " + short + " on origin/" + branch + " without resending. " + outcome + ".");
  credit(save, pending);
  return "settled";
}

export function send(save: Save, proposal: Proposal, head: string | undefined) {
  const { branch, expected, commit, step, paths } = proposal;
  const ref = "refs/heads/" + branch;
  if (save.state.pending || !fullCommit(commit) || (expected && !containsCommit(save.git, commit, expected)))
    throw Error("cannot verify fast-forward to " + branch);
  if (step === "snapshot" || step === "resolution" || branch === save.scope.main) checkOnlyDocs(paths);
  save.check(head);
  if (expected === commit) {
    credit(save, proposal);
    return "accepted";
  }
  // A snapshot has what the branch brought to origin just before.
  const hold = save.gate(branch, step === "snapshot" || step === "final" ? undefined : commit);
  if (hold) throw Error(hold.reason);
  const watch = branch === save.scope.branch ? save.watch : undefined;
  if (proposal.documents?.requestId) pinProposal(save.git, proposal.documents.requestId, commit);
  save.state.pending = proposal;
  save.record();
  watch?.before(expected, commit);
  save.turn?.check();
  const noHooks = !proposal.documents && (step === "resolution" || step === "catch-up");
  const result = networkGit(save.git).run(["push", "--porcelain", ...(proposal.documents ? NOTHING_ELSE : []), ...(noHooks ? ["--no-verify"] : []),
    "--force-with-lease=" + ref + ":" + expected, "origin", commit + ":" + ref], noHooks ? NETWORK : PUSH_WITH_HOOKS);
  const outcome = reply(result, ref);
  if (outcome.kind === "unknown") {
    if (reconcile(save) === "never arrived") {
      if (proposal.documents?.requestId) return "race";
      throw Error("the push to " + branch + " didn't arrive. Run this again");
    };
  } else if (outcome.kind === "confirmed") {
    save.check();
    credit(save, proposal);
  } else {
    watch?.refused(expected, commit);
    delete save.state.pending;
    save.record();
    if (outcome.kind === "conflict") return "race";
    throw Error("git push failed: " + outcome.reason);
  }
  return "accepted";
}

export class RetryDelivery extends Error {}

export function onLatestMain<T>(save: Save, attempt: (tip: string) => T | "race"): T | "race" {
  for (let tries = 0; tries < 2; tries++) {
    const pinned = pinDefault(save.git, save.scope.main);
    if (!pinned.ok) throw new RetryDelivery(pinned.reason);
    const result = attempt(pinned.value);
    if (result !== "race") return result;
  }
  return "race";
}

export function trackBranch(git: Git, branch: string) {
  const upstream = git.out(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (!upstream.ok || upstream.value !== "origin/" + branch)
    requireValue(git.out(["branch", "--set-upstream-to=origin/" + branch, "--", branch]));
}
