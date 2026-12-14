import { terminalWord } from "../launch/request";
import { oneLine } from "../plan/ops/phase-state";

const gateApproval = /^(?:I (?:explicitly )?)?approve (?:this|the) gate[.!]?$/i;
const legacyGate = /^Approve gate [a-f0-9]{16}$/;
const deferred = /^(?:please )?(?:wait|stop|pause|cancel|hold|skip|later|maybe|not yet|not now|not sure|never mind|defer|unsure|undecided|i don['’]t know|let me think|don['’]t record)\b/i;
const command = /^(?:[/$]|(?:yes,? |please )?(?:ask|park|answer|unpark|resume|execute|update|handoff|status|question list|approve gate|launch|publish|deploy|merge)\b)/i;
const unrelated = /^(?:thanks?|thank you|hello|hey|hi|what|why|how|when|where|can you|could you|show me|tell me|different topic|unrelated)\b/i;

export function decisionText(kind: "approval" | "reply", text: string) {
  if (!text.isWellFormed() || !terminalWord(text) || text !== oneLine(text)) return;
  if (kind === "approval") return gateApproval.test(text) ? text : undefined;
  if (deferred.test(text) || command.test(text) || unrelated.test(text) || gateApproval.test(text)) return;
  if (text.includes("?") || !/[\p{L}\p{N}]/u.test(text)) return;
  return text;
}

export function recordedGateApproval(text: string, version: string, approvedVersion: unknown) {
  return approvedVersion === undefined ? legacyGate.test(text)
    : approvedVersion === version && !!decisionText("approval", text);
}
