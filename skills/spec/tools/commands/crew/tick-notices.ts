import { handledReviews } from "../../crew/wait-project";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { decisions, observationFailed } from "../../crew/decisions";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { pauseIdentity, witnessed } from "../../crew/run-authority";
import { parseRunFile } from "../../crew/run-state";
import { withControl } from "../../crew/controller";
import type { SchedulingResult } from "./tick-result";

export async function recordNotices(store: RunFileStore, original: string, deps: CrewDeps, result: SchedulingResult) {
  if (result.kind === "busy" || (result.kind === "scheduled" && result.complete)) return result;
  const text = store.read();
  if (!text || pauseIdentity(text) !== pauseIdentity(original) || parseRunFile(text).state !== "running"
    || (deps.pass && (!deps.pass.authorized(text) || !witnessed(store.path, text)))) return result;
  if (result.kind !== "scheduled" || result.observation === "unavailable") {
    if (deps.pass?.grant.version === 2) {
      const saved = observationFailed(text);
      if (saved !== text) await withControl(store, text, false, () => changeIfUnchanged(store.path, text, saved));
    }
    return result;
  }
  const { saved, prompts, reviewChanged } = decisions(text, result.pending, result.report.forYou, !deps.pass,
    result.capacity || result.uncertain.length > 0, handledReviews(store, text));
  if (reviewChanged && !deps.pass) result.report.forYou.push("Held PR review changed. Check the current head and review before acting.");
  if (saved !== text && !await withControl(store, text, false, () => changeIfUnchanged(store.path, text, saved))) {
    result.report.forYou.push("Crew run changed. Refresh outstanding decisions.");
    return result;
  }
  return { ...result, questions: prompts };
}
