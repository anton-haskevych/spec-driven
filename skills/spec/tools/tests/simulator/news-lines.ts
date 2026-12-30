import type { Facts } from "./what-concerns";

// What a line of news says, read as its session reads it. Each kind of line is written out here once more, so a new wording
// has to be added.

export type Said =
  // It says how these are now. `by`: who is named for it, and for which phases.
  | { facts: readonly string[]; by?: { names: string | undefined; about: readonly string[] } }
  | { lost: string; to?: string }
  | { notKept: true }
  // `theirs`: what the session's own change took the place of.
  | { replaced: string; theirs: string; who: string }
  // It isn't so, or nobody here knows such a line.
  | { wrong: string };

export function readLine(line: string, now: Facts): Said {
  const all = (start: string) => [...now.keys()].filter((fact) => fact.startsWith(start));
  for (const [pattern, read] of LINES) {
    const found = pattern.exec(line);
    if (found) return read(found.slice(1), now, all);
  }
  return { wrong: "was told something that nobody here knows" };
}

// How a line speaks of a fact. A task by its number, and what a phase is for in words.
function saysOf(fact: string): RegExp {
  const [, , phase, about] = fact.split(" ");
  const said = { title: "is called", outcome: "has another outcome", gate: "has the gate", waits: "(?:now needs|now same-files|now why|needs nothing now)" }[about!];
  return said ? new RegExp(`phase ${phase} ${said}`) : new RegExp(about!.replace(".", "\\."));
}

const digits = (text: string) => text.match(/\d/g) ?? [];

type Read = (parts: (string | undefined)[], now: Facts, all: (start: string) => string[]) => Said;
const LINES: readonly (readonly [RegExp, Read])[] = [
  [/^alpha has the status "(\w+)" now(?: \((.+)\))?\.$/, ([status, names], now) => now.get("status alpha") === status ? { facts: ["status alpha"], by: { names, about: ["alpha"] } } : { wrong: "heard a wrong status" }],
  // Up to five changes are spelled out, and only a single task's words.
  [/^(?:(.+) changed )?(?:[Tt]he plan|[Pp]hase (\w+)) of (\w+)(?: changed)?: (.+?)\.(?: (?:Your phase|Phase|The spec) .* waits for it\.| Reread it and decide whether it changes your work\.)?$/, ([names, phase, spec, what = ""], now, all) => {
    const facts = all(`words ${spec} ${phase ? `${phase} ` : ""}`), quoted = [...what.matchAll(/"(.+?)"/g)].map(([, words]) => words);
    if (quoted.some((words) => !facts.some((fact) => now.get(fact) === words))) return { wrong: "heard words that are not there" };
    return { facts: facts.filter((fact) => saysOf(fact).test(what) || / \d+ more$/.test(what)), by: { names, about: phase ? [`${spec} ${phase}`] : [`${spec} 1`, `${spec} 2`] } };
  }],
  [/^Other phases of alpha changed too: (.+)\.$/, ([phases = ""], _, all) => ({ facts: digits(phases).flatMap((phase) => all(`words alpha ${phase} `)) })],
  [/^(?:Phases? (.+) of )?(\w+) (?:is|are) (.+?)\.(?: (?:Your phase|Phase|The spec) .*)?$/, ([phases, spec, how], now) => {
    const facts = phases ? digits(phases).map((phase) => `progress ${spec} ${phase}`) : [`progress ${spec}`];
    return facts.every((fact) => now.get(fact) === how!.replace("open again", "open")) ? { facts } : { wrong: "heard wrongly how far something is" };
  }],
  [/^Taras answered (\w+) on phase (\w+) of alpha: "(.+)"$/, ([question, phase, words], now) => {
    const fact = `answer alpha ${phase} ${question}`;
    return now.get(fact) === words ? { facts: [fact] } : { wrong: "heard a wrong answer" };
  }],
  [/^(?:(\w+) took|Nobody holds) phase (\w+) of alpha/, ([to, phase]) => ({ lost: phase!, ...(to && { to }) })],
  [/^Your tick on .* is not on the board: .*record status/, () => ({ notKept: true })],
  [/^Your change to task (\S+) in phase (\w+) of alpha replaced (\w+)'s\. Theirs was: "(.+)"$/, ([task, phase, who, theirs]) => ({ replaced: `words alpha ${phase} ${task}`, theirs: theirs!, who: who! })],
  [/^Your .* was not kept/, () => ({ notKept: true })],
];
