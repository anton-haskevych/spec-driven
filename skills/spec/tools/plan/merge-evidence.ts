import { contains } from "../core/contains-commit";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Contained, HeadEvidence, MergeEvidence } from "./delivery-history";
import { answerBook, type Bring } from "./git-answers";
import { isNoCode, type GitAnswers, type KeptAnswers } from "./stored-answers";

// What Git knows about merges, in the words of the rules of proof.

// Of answers that start no process. The plan of a write that runs again takes only this.
export interface KeptEvidence extends MergeEvidence {
  readonly neverAsks: true;
}

export const keptEvidence = (answers: KeptAnswers): KeptEvidence => ({ ...evidenceFrom(answers), neverAsks: true });

export function localHeads(git: Git): HeadEvidence {
  return { inHead: (sha, { head }) => {
    const isThere = contains(git, head, sha);
    return isThere === "unknown" ? isThere : isThere ? "yes" : "no";
  } };
}

// `fetched`: the caller has just brought the default branch up to date.
export function gitMergeEvidence(git: Git, branch: string, fetched = false): MergeEvidence {
  const bring = broughtOnce(git, fetched ? [branch] : []);
  const answers = answerBook(git, { name: branch, rev: `refs/remotes/origin/${branch}` }, bring).asking();
  return { ...evidenceFrom(answers), onDefault(sha) {
    const known = answers.isOnMain(sha);
    if (known === "yes" || bring(branch) !== "came") return known;
    answers.commitsCame();
    return answers.isOnMain(sha);
  } };
}

// Each ref is tried once. One that didn't come counts as failed from then on.
export function broughtOnce(git: Git, here: readonly string[] = []): Bring {
  const isHere = new Map(here.map((ref) => [ref, true]));
  return (ref, isNeeded = () => true) => {
    const before = isHere.get(ref);
    if (before !== undefined) return before ? "not needed" : "failed";
    if (!isNeeded()) return "not needed";
    const came = networkGit(git).run(["fetch", "-q", "--no-tags", "--no-write-fetch-head", "origin", ref], NETWORK).code === 0;
    isHere.set(ref, came);
    return came ? "came" : "failed";
  };
}

// A squash merge leaves the PR's own commits on no branch; GitHub keeps them under refs/pull.
export function evidenceFrom(answers: GitAnswers): MergeEvidence {
  return {
    onDefault: answers.isOnMain,
    inHead: (sha, { number, head }) => answers.isIn(sha, head, `refs/pull/${number}/head`),
    addsNoCode(sha, { head }): Contained {
      const hasPr = answers.isIn(head, sha);
      if (hasPr !== "yes") return hasPr;
      const paths = answers.addedPaths(sha, head);
      return paths === "unknown" ? paths : isNoCode(paths) ? "yes" : "no";
    },
  };
}
