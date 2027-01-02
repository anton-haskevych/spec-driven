import type { Git } from "../core/git";
import { inHub } from "../hub/open";
import { projectHere } from "../workspaces/clone-hub";
import { answersInHub, type AnswerStore } from "./git-answer-store";

// The answers that this clone's project has in the hub, for a command that has no hub open. The project is found with the first
// question, because that starts Git. Without an origin or a hub each command asks for itself.
export function answersHere(git: Git): AnswerStore {
  let here: { project?: string } | undefined;
  const withStore = <T>(work: (store: AnswerStore) => T): T | undefined => {
    const { project } = here ??= { ...projectHere(git) };
    if (project === undefined) return undefined;
    const done = inHub((hub) => ({ ok: true, value: work(answersInHub(hub, project)) }));
    return done.ok ? done.value : undefined;
  };
  return {
    find: (question) => withStore((store) => store.find(question)),
    keep: (question, answer) => void withStore((store) => store.keep(question, answer)),
  };
}
