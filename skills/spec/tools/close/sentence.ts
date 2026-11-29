import type { CloseVerdict } from "./verdict";

// design.md → The close sentence: modes print these words as is, so no other file phrases a close.
const DOCS_REACHED = "I wrote everything I learned into the docs and reconciled them; they and my code are on the remote";
const CLOSE = "Yes, you can close.";

export function closeSentence(verdict: CloseVerdict): string {
  switch (verdict.kind) {
    case "main":
      return `I wrote everything I learned into the docs, reconciled and pushed them to main; all my work is on the remote. ${CLOSE}`;
    case "pr":
      return `${DOCS_REACHED} in PR #${verdict.pr} (${verdict.branch}), headed to main. ${CLOSE}`;
    case "unopened":
      return `${DOCS_REACHED} on ${verdict.branch}, whose PR opens when ${phaseList(verdict.opensAfter)} done. ${CLOSE}`;
    case "blocked":
      return `Not yet: ${verdict.blocker.thing} — ${verdict.blocker.next}.`;
  }
}

export function closeLine(verdict: CloseVerdict): string {
  switch (verdict.kind) {
    case "main":
      return "Close: safe · on main";
    case "pr":
      return `Close: safe · PR #${verdict.pr} (${verdict.branch})`;
    case "unopened":
      return `Close: safe · ${verdict.branch}, PR opens after ${phaseList(verdict.opensAfter).replace(/ (is|are)$/, "")}`;
    case "blocked":
      return `close-check: ${verdict.blocker.thing} — ${verdict.blocker.next}`;
  }
}

function phaseList(ids: readonly string[]): string {
  if (ids.length <= 1) return `phase ${ids[0] ?? "?"} is`;
  return `phases ${ids.slice(0, -1).join(", ")} and ${ids.at(-1)} are`;
}
