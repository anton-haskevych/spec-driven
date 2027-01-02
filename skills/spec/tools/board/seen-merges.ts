import { inHub } from "../hub/open";
import { answersInHub, type AnswerStore } from "../plan/git-answer-store";
import { pathsOf, questionKey, type Question } from "../plan/git-answer-rules";
import { evidenceFrom } from "../plan/merge-evidence";
import { unrecordedPrs, type SeenWorld } from "../plan/seen-prs";
import { hopefulAnswers, isNoCode, storedAnswers } from "../plan/stored-answers";
import type { Shared } from "../sync/shared";

const NOTHING: Pick<AnswerStore, "find"> = { find: () => undefined };

// What GitHub shows and the board doesn't have yet, from what Git said before. No Git is started for it. Owed are also merges
// that may still be proven: a settle looks at them next, and nobody may give up the wait for one until then.
export function seenMerges(world: SeenWorld & { defaultBranch: string }, shared?: Pick<Shared, "project" | "main" | "lookedAt">): ReturnType<typeof unrecordedPrs> {
  // The main a settle judges by. This clone's own can be another one.
  const main = { name: world.defaultBranch, rev: shared?.main?.tip ?? "" };
  const judge = (store: Pick<AnswerStore, "find">) => {
    const stored = storedAnswers(store, main), hopeful = evidenceFrom(hopefulAnswers(store, main, (question) => isOpen(question, store, shared?.lookedAt)));
    return unrecordedPrs(world, () => ({ isAncestor: (sha, of) => stored.isIn(sha, of) === "yes", evidence: hopeful }));
  };
  const found = shared && inHub((hub) => ({ ok: true, value: judge(answersInHub(hub, shared.project)) }));
  return found?.ok ? found.value : judge(NOTHING);
}

// Nothing is kept about it, and no settle is known to have looked. Main grows, so it can have a merge by now. Code that a commit
// brought beside its PR was there before too, so the answer about an older main will do until somebody asks again.
function isOpen(question: Question, store: Pick<AnswerStore, "find">, lookedAt: Shared["lookedAt"] | undefined): boolean {
  if (!lookedAt) return true;
  if (lookedAt.isCurrent || lookedAt.unanswerable.has(questionKey(question))) return false;
  const before = question.asks === "paths added" ? store.find(question) : undefined;
  return !before || isNoCode(pathsOf(before.answer));
}
