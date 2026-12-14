import { isPhaseId, normalizePhaseHint } from "../context/request";

const assent = new Set([
  "yes", "y", "yep", "yeah", "sure", "ok", "okay", "go ahead", "go for it", "do it", "proceed", "sounds good",
  "let's go", "let's do this", "let's do it", "go", "continue", "resume", "start", "execute", "run", "implement",
  "build", "do this phase", "that one", "this one", "the next one", "the suggested phase", "start it", "resume it",
]);

export type PickupAction = "resume" | "start" | "sync";

export function resumeChoice(text: string, suggested: string, action: PickupAction = "resume") {
  if (action === "sync") return text === "Yes, sync" ? suggested : undefined;
  if (!text || text.length > 160 || /[\r\n?]/.test(text)) return;
  const words = text.trim().toLowerCase().replaceAll("’", "'").replace(/[.!]+$/, "").replace(/[ \t]+/g, " ");
  const choice = words.replace(/^(?:actually|yes|yeah|yep|ok|okay|sure),? /, "")
    .replace(/^please /, "").replace(/,? please$/, "");
  if (action === "start" && (choice === "resume" || choice.startsWith("resume "))) return;
  if (assent.has(choice)) return suggested;
  const reference = choice.replace(/^(?:let's |go ahead and )?(?:do|take|start(?: with)?|execute|run|implement|build|resume|continue(?: with)?|go with|work on|proceed with) /, "")
    .replace(/ (?:first|instead)$/, "");
  if (["that one", "this one", "the next one", "this phase"].includes(reference)) return suggested;
  const phase = normalizePhaseHint(reference);
  if (!isPhaseId(reference) || !/^\d/.test(phase) || phase.length > 32) return;
  return phase === suggested.toLowerCase() ? suggested : phase;
}
