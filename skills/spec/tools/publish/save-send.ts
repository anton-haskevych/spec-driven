import { fullCommit } from "../core/commit";
import { gitFailureReason, type Git } from "../core/git";
import { NETWORK, NOTHING_ELSE, PUSH_WITH_HOOKS, refLine } from "../core/remote-push";
import type { RunResult } from "../core/run";
import type { Proposal, Save } from "./save-attempt";
import { checkOnlyDocs, requireValue } from "./save-scope";
import { pinDefault } from "./snapshot";

export function advertised(git: Git, branch: string) {
  const ref = "refs/heads/" + branch;
  const row = requireValue(git.out(["ls-remote", "--refs", "origin", ref], NETWORK));
  if (!row) return "";
  const tip = row.split("\t")[0]!;
  if (!fullCommit(tip) || row !== tip + "\t" + ref) throw Error("cannot verify origin/" + branch);
  return tip;
}

export function containsCommit(git: Git, commit: string, base: string) {
  return git.run(["--no-replace-objects", "merge-base", "--is-ancestor", base, commit]).code === 0;
}

const isWithout = (git: Git, base: string, commit: string) =>
  git.run(["--no-replace-objects", "merge-base", "--is-ancestor", base, commit]).code === 1;

export function reply(result: RunResult, ref: string) {
  if (result.code === 0) return "accepted";
  const line = refLine(result, ref);
  if (line?.startsWith("!")) {
    return /\[rejected\] \((stale info|non-fast-forward|fetch first)\)/.test(line) ? "race" : "rejected";
  }
  if (result.code === 1 && !result.stdout && /^error: failed to push some refs/m.test(result.stderr)
    && !/^fatal:|^remote:|disconnect|timed out/im.test(result.stderr)) return "rejected";
  return "unknown";
}

function credit(save: Save, { step, documents, commit }: Proposal) {
  if (documents) {
    const { source, base, paths, bases, scope } = documents;
    save.state.receipt = { source, base, paths, bases, origin: scope.origin, landed: commit };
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
  const { branch, commit, paths, documents } = pending;
  if (documents && documents.scope.origin !== save.scope.origin) throw Error("publication destination changed");
  const short = commit.slice(0, 7);
  const unknown = "publication unconfirmed for " + short + " on origin/" + branch + ". Preserve the attempt. Do not resend.";
  save.check();
  const read = pinDefault(save.git, branch, NETWORK);
  if (read.ok ? isWithout(save.git, commit, read.value) : read.absent) {
    delete save.state.pending;
    save.record();
    return "never arrived";
  }
  if (!read.ok || !containsCommit(save.git, read.value, commit)) throw Error(unknown);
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
  save.state.pending = proposal;
  save.record();
  watch?.before(expected, commit);
  const noHooks = !proposal.documents && (step === "resolution" || step === "catch-up");
  const result = save.git.run(["push", "--porcelain", ...(proposal.documents ? NOTHING_ELSE : []), ...(noHooks ? ["--no-verify"] : []),
    "--force-with-lease=" + ref + ":" + expected, "origin", commit + ":" + ref], noHooks ? NETWORK : PUSH_WITH_HOOKS);
  const outcome = reply(result, ref);
  if (outcome === "unknown") {
    if (reconcile(save) === "never arrived") throw Error("the push to " + branch + " didn't arrive. Run this again");
  } else if (outcome === "accepted") {
    save.check();
    credit(save, proposal);
  } else {
    watch?.refused(expected, commit);
    delete save.state.pending;
    save.record();
    if (outcome === "race") return outcome;
    throw Error("git push failed: " + (gitFailureReason(result.stderr) || "rejected"));
  }
  return "accepted";
}

export function trackBranch(git: Git, branch: string) {
  const upstream = git.out(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  if (!upstream.ok || upstream.value !== "origin/" + branch)
    requireValue(git.out(["branch", "--set-upstream-to=origin/" + branch, "--", branch]));
}
