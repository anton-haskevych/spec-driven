import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { Pickup } from "./pickup-state";
import { checkReceipts } from "./planning-decisions-native";
import type { ProbeRpc } from "./probe-rpc";
import type { ReviewBridgePorts } from "./review-bridge";

export interface ReviewTurn { id: string; input: string; final?: string }
type Reports = Parameters<ReviewBridgePorts["synthesize"]>[0];

function field(value: string) {
  return !!value && value === value.trim() && !/[|<>\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(value);
}

function naturalAnswer(question: string, line: string) {
  if (!field(line)) return;
  if (/^(?:you decide|your call|choose for me)[.!]?$/i.test(line)) return "delegated";
  if (/^(?:defer this|leave (?:it|this) open(?: for now)?)[.!]?$/i.test(line)) return "deferred";
  const choice = line.toLowerCase().replace(/^please /, "").replace(/[.!]$/, "");
  if (/^(yes|no|ok|sure|maybe|stop|cancel)$/.test(choice)) return;
  const options = question.toLowerCase().split(" — ").at(-1)!.split("?")[0]!.split(/\s+or\s+/);
  const matches = options.filter(part => {
    const option = part.trim().replace(/^(?:should we |do we |would you prefer )/, "");
    return !!option && [option, "use " + option, "choose " + option, "i prefer " + option].includes(choice);
  });
  if (options.length >= 2 && matches.length === 1) return "answered";
}

export function coversRethinks(reports: { role: string; verdict: string }[], questions: string[]) {
  return reports.every(s => s.verdict !== "rethink" || questions.some(q => q.startsWith(s.role + " — ") && q.length > s.role.length + 3));
}

export function reviewAnswers(questions: string[], input: string) {
  const lines = input.split("\n");
  if (questions.some(q => !field(q)) || new Set(questions).size !== questions.length
    || lines.length !== questions.length) throw Error("Review answer changed");
  return lines.map((line, index) => {
    const natural = naturalAnswer(questions[index]!, line);
    if (natural) return natural + " | " + questions[index] + " | " + line;
    const [status, answer] = line.split(" | ");
    if (!status || !["answered", "delegated", "deferred"].includes(status) || !answer || !field(answer)
      || line !== status + " | " + answer) throw Error("Unclear review answer");
    return status + " | " + questions[index] + " | " + answer;
  });
}

// Review evidence validates the shape of these rows. Also require the exact
// decisions from the reviewer root, including explicit delegation or deferral.
export function matchesReviewDecisions(text: string, rows: string[]) {
  let sections = 0;
  let inside = false;
  const actual: string[] = [];
  const reject = () => { if (inside) actual.push(""); return ""; };
  Bun.markdown.render(text, {
    strikethrough: reject, image: reject, blockquote: reject, code: reject,
    heading(body, { level }) {
      if (level === 2) {
        inside = body.trim() === "Forks put to the user";
        if (inside) sections++;
      }
      return "";
    },
    listItem(body, meta) {
      if (inside) actual.push(meta.depth || meta.ordered || meta.checked !== undefined ? "" : body);
      return "";
    },
    paragraph(body) { if (inside) actual.push(""); return body; },
  });
  const expected = rows.length ? rows : ["none"];
  return sections === 1 && actual.length === expected.length && actual.every((line, i) => line === expected[i]);
}

export function reviewDecisions(pickup: Pickup, turns: ReviewTurn[], checkpointed = false) {
  const receipts: Parameters<typeof checkReceipts>[2][number][] = [];
  const rows: string[] = [];
  let waiting = false;
  return {
    ask(stage: "council" | "specialists", questions: string[], reports: Reports) {
      if (waiting || questions.some(q => !field(q)) || new Set(questions).size !== questions.length)
        throw Error("Invalid review questions");
      if (!questions.length) return;
      const current = turns[receipts.length]!;
      const question = [
        "Local " + stage + " review of " + pickup.spec + " at " + pickup.head,
        ...questions.map((q, i) => (i + 1) + ". " + q),
        "Name your choice for each question in order, one per line. You can also say “you decide” or “leave it open”.",
        // Direct review has no durable panel checkpoint. Bind the underlying advice visibly.
        ...checkpointed ? [] : reports.reports.map(r => r.role + "\n" + r.text),
      ].join("\n\n");
      const next = turns[receipts.length + 1];
      if (!next) {
        waiting = true;
        return question;
      }
      if (current.final !== question) throw Error("Review answer changed");
      rows.push(...reviewAnswers(questions, next.input));
      receipts.push({ questionTurn: current.id, question, turn: next.id, reply: next.input });
    },
    async verify(rpc: ProbeRpc) {
      if (turns.length !== receipts.length + 1) throw Error("Unmatched reviewer turn");
      if (receipts.length) await checkReceipts(rpc, {
        cwd: pickup.cwd, author: { source: LOCAL_CODEX, id: pickup.successor! },
      }, receipts);
    },
    matches: (text: string) => !waiting && matchesReviewDecisions(text, rows),
    rows,
  };
}
