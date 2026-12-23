import { sectionLines, withSection, withoutSection } from "../core/markdown-sections";
import type { QuestionRow } from "../questions/list";
import { controllerToken } from "./run-state";
import { digest } from "../core/digest";

const heading = "Scheduling decisions";

export function observationFailed(text: string) {
  const prior = new Set(sectionLines(text, heading));
  prior.add("pending");
  prior.add("retry");
  return withSection(text, heading, [...prior]);
}

export function ownerPending(text: string) {
  return sectionLines(text, heading).includes("pending");
}

export function retryDue(text: string) {
  return sectionLines(text, heading).includes("retry");
}

// Keep only fingerprints for currently open decisions. The board retains the questions and answers.
export function decisions(text: string, questions: QuestionRow[], warnings: string[], foreground: boolean, retry: boolean, reviews: string[][]) {
  const controller = controllerToken(text);
  const before = new Set(sectionLines(text, heading));
  const ids = questions.map(q => digest([controller, q.spec, q.id, q.version]));
  const open = new Set([...ids, ...warnings.map(line => digest([controller, line]))]);
  const delivered = [...open].filter(id => foreground || before.has(id));
  const lines = [...delivered];
  const prior = [...before].find(line => line.startsWith("reviews "));
  const current = reviews.length ? "reviews " + digest([controller, reviews]) : undefined;
  const acknowledged = foreground ? current : prior;
  if (acknowledged) lines.push(acknowledged);
  if (delivered.length !== open.size || current !== acknowledged) lines.push("pending");
  if (retry) lines.push("retry");
  const saved = lines.length ? withSection(text, heading, lines) : withoutSection(text, heading);
  return { saved, reviewChanged: prior !== current, prompts: foreground ? questions.filter((_, i) => !before.has(ids[i]!)) : [] };
}
