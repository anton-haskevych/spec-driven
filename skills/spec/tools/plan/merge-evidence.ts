import { contains } from "../core/contains-commit";
import type { Git } from "../core/git";
import { originTip } from "../core/local-commits";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import { gitFailureReason } from "../core/git";
import { answersHere } from "./answers-here";
import type { Contained, HeadEvidence, Kept, MergeEvidence } from "./delivery-history";
import { answerBook, type Bring } from "./git-answers";
import type { IsAncestor } from "./pr-sync";
import { isNoCode, type GitAnswers, type GitStop, type KeptAnswers } from "./stored-answers";

// What Git knows about merges, in the words of the rules of proof.

export const keptEvidence = (answers: KeptAnswers): Kept<MergeEvidence> => ({ ...evidenceFrom(answers), neverAsks: true });

export const keptAncestry = (answers: KeptAnswers): Kept<IsAncestor> => Object.assign(ancestryFrom(answers), { neverAsks: true } as const);

export const ancestryFrom = (answers: Pick<GitAnswers, "isIn">): IsAncestor => (sha, of) => answers.isIn(sha, of) === "yes";

// Of commits that are here. Nothing is fetched, and main isn't asked about.
function commitAnswers(git: Git): Pick<GitAnswers, "isIn"> {
  return answerBook(git, { name: "", rev: "" }, () => "not needed", answersHere(git)).asking();
}

export function localHeads(git: Git): HeadEvidence {
  const answers = commitAnswers(git);
  return { inHead: (sha, { head }) => answers.isIn(sha, head) };
}

export const gitAncestry = (git: Git): IsAncestor => ancestryFrom(commitAnswers(git));

// What a PR shipped is in this clone and Git can read it, brought if need be. Another clone can have answered about it, so no
// kept answer says that.
export function hasShipped(git: Git, { number, head }: { number: number; head: string }): boolean {
  const isHere = () => contains(git, head, head) === true;
  return isHere() || (broughtOnce(git)(headOf(number)) === "came" && isHere());
}

// `fetched`: the caller has just brought the default branch up to date.
export function gitMergeEvidence(git: Git, branch: string, fetched = false): MergeEvidence {
  const bring = broughtOnce(git, fetched ? [branch] : []), store = answersHere(git);
  // Answers belong to one tip of main. So main is brought here, and then they start over with the new one.
  const bringPr: Bring = (ref, isNeeded) => ref === branch ? "not needed" : bring(ref, isNeeded);
  const aboutMainNow = () => {
    const tip = originTip(git, branch);
    return answerBook(git, { name: branch, rev: tip.ok && tip.value ? tip.value : `refs/remotes/origin/${branch}` }, bringPr, store).asking();
  };
  let answers = aboutMainNow();
  return {
    onDefault(sha) {
      const known = answers.isOnMain(sha);
      if (known === "yes" || bring(branch) !== "came") return known;
      answers = aboutMainNow();
      return answers.isOnMain(sha);
    },
    inHead: (sha, pr) => evidenceFrom(answers).inHead(sha, pr),
    addsNoCode: (sha, pr) => evidenceFrom(answers).addsNoCode(sha, pr),
  };
}

// Each ref is tried once. One that didn't come counts as failed from then on.
export function broughtOnce(git: Git, here: readonly string[] = []): Bring {
  const tried = new Map<string, GitStop | undefined>(here.map((ref) => [ref, undefined]));
  return (ref, isNeeded = () => true) => {
    if (tried.has(ref)) return tried.get(ref) ?? "not needed";
    if (!isNeeded()) return "not needed";
    const { code, stderr } = networkGit(git).run(["fetch", "-q", "--no-tags", "--no-write-fetch-head", "origin", ref], NETWORK);
    const stop: GitStop | undefined = code === 0 ? undefined : { why: "GitHub was silent", raw: `fetch ${ref}: ${gitFailureReason(stderr) || `exit ${code}`}` };
    tried.set(ref, stop);
    return stop ?? "came";
  };
}

// A squash merge leaves the PR's own commits on no branch; GitHub keeps them under refs/pull.
const headOf = (number: number) => `refs/pull/${number}/head`;

export function evidenceFrom(answers: GitAnswers): MergeEvidence {
  return {
    onDefault: answers.isOnMain,
    inHead: (sha, { number, head }) => answers.isIn(sha, head, headOf(number)),
    addsNoCode(sha, { head }): Contained {
      const hasPr = answers.isIn(head, sha);
      if (hasPr !== "yes") return hasPr;
      const paths = answers.addedPaths(sha, head);
      return paths === "unknown" ? paths : isNoCode(paths) ? "yes" : "no";
    },
  };
}
