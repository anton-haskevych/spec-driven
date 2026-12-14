import assert from "node:assert/strict";

// A pickup offers the actual phase and effect. A sync or publication still
// has its own explicit decision, independent of accepting a phase.
export function checkQuestion(question: string, reply: string, phase: string) {
  if (reply !== "Yes, resume" && reply !== "Yes, start") {
    assert(question.includes(reply), question);
    return;
  }
  const action = reply === "Yes, resume" ? "Resume" : "Start";
  assert(question.split("\n").some(line => line.startsWith(action + " alpha phase " + phase + " on ")), question);
  assert(question.includes("claim the phase on origin and start shared execution"), question);
  assert(!question.includes(reply), question);
}
