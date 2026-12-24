import type { QuestionNow } from "../../crew/actions/talk-to-cloud";
import type { OpenQuestion } from "../../crew/rules/cloud-run";
import type { Worker } from "../../crew/rules/crews";
import type { Phase } from "./plan";

// What cloud workers asked, and what one makes of the messages it gets. It goes by its rules: a number it knows is
// confirmed and not done twice, and a gap that nobody explains is a question.

export interface Asked { spec: string; phase: string; by: string; at: string; text: string; answer?: string; saved: "here" | "origin" }

// `known`: the numbers it has done. `answers`: how often it acted on the answer to each question.
export interface Mind { known: Set<number>; answers: Map<string, number>; texts: Map<number, string> }

const withoutGap = (text: string) => text.replace(/^Message [\d, ]+ may never .*\n\n/m, "");

export function hears(mind: Mind, title: string, message: string): string[] {
  const number = Number(/^Message (\d+)\n/.exec(message)?.[1]), body = message.replace(/^Message \d+\n\n/, "");
  const before = mind.texts.get(number), wrong = before !== undefined && before !== withoutGap(body) ? [`${title} got two messages with number ${number}`] : [];
  mind.texts.set(number, withoutGap(body));
  if (mind.known.has(number)) return wrong;
  const explained = new Set((/^Message ([\d, ]+) may never/.exec(body)?.[1] ?? "").split(", ").map(Number));
  const missing = Array.from({ length: number - 1 }, (_, at) => at + 1).filter((each) => !mind.known.has(each) && !explained.has(each));
  for (const each of explained) mind.known.add(each);
  mind.known.add(number);
  const question = /The answer to your question "((?:.|\n)*?)":/.exec(body)?.[1];
  if (question !== undefined) mind.answers.set(question, (mind.answers.get(question) ?? 0) + 1);
  return [...wrong, ...missing.map((each) => `${title} has to ask what message ${each} said`)];
}

// The questions as the board and the crew keep them, and the person who answers.
export function askedQuestions(plan: readonly Phase[]) {
  const asked: Asked[] = [];
  const phaseOf = ({ spec, phase }: Asked) => plan.find((each) => each.spec === spec && each.id === phase)!;
  const isOpen = (each: Asked) => each.answer === undefined;
  const isHeld = (one: Asked) => asked.some((each) => isOpen(each) && phaseOf(each) === phaseOf(one));
  return {
    all: () => asked,
    open: () => asked.filter(isOpen),
    put(question: Omit<Asked, "saved">) {
      const same = asked.find((each) => isOpen(each) && each.by === question.by);
      if (same) Object.assign(same, question);
      else asked.push({ ...question, saved: "here" });
      phaseOf(asked.at(-1)!).asked = true;
    },
    // The same open one keeps its number.
    askCrew({ spec, target: phase, session: by = "" }: Worker, text: string): number {
      const same = asked.findIndex((each) => isOpen(each) && each.text === text);
      if (same >= 0) return same;
      asked.push({ spec, phase, by: "crew", at: `${by} ${asked.length}`, text, saved: "origin" });
      phaseOf(asked.at(-1)!).asked = true;
      return asked.length - 1;
    },
    answer(one: Asked) {
      one.answer = `yes to ${one.text}`;
      phaseOf(one).asked = isHeld(one);
    },
    leave({ cloud }: Worker): string | undefined {
      const { question } = cloud!, one = question && "crew" in question.on ? asked[question.on.crew] : undefined;
      if (one && isOpen(one)) phaseOf(Object.assign(one, { answer: "closed" })).asked = isHeld(one);
      return undefined;
    },
    // The board didn't keep it.
    drop(by: string): boolean {
      const one = asked.find((each) => each.by === by && each.saved === "here");
      if (one) phaseOf(Object.assign(one, { by: "nobody", answer: "dropped" })).asked = isHeld(one);
      return one !== undefined;
    },
    sent(by: string) { for (const each of asked) if (each.by === by) each.saved = "origin"; },
    now({ session }: Worker, { on }: OpenQuestion): QuestionNow {
      const one = "crew" in on ? asked[on.crew] : asked.findLast((each) => each.by === session && each.at === on.board);
      if (!one) return { kind: "gone" };
      return one.answer === undefined ? { kind: "open" } : { kind: "answered", question: one.text, words: one.answer, by: "anton" };
    },
  };
}
