import type { PhaseDoc } from "../../plan/docs/phase-doc";
import type { SpecDoc } from "../../plan/docs/spec-doc";
import type { QuestionDoc } from "../../questions/question-doc";
import { RELEASE_LAYOUT } from "../../record/layout";
import { joinedDocs, phaseDoc, task } from "../record-factories";

// What a session that works on alpha has to know, read from origin's documents by hand. It shares nothing with the rules in
// sessions/, or it would only repeat them.

const tasks = (phase: string) => ["1", "2"].map((n) => task({ id: `${phase}.${n}`, text: `first words of ${phase}.${n}` }));

export const BOARD: Record<string, unknown> = {
  ...joinedDocs("alpha", [phaseDoc({ id: "1", needsMerged: ["beta#1"], tasks: tasks("1") }), phaseDoc({ id: "2", needs: ["1"], tasks: tasks("2") })], { layout: RELEASE_LAYOUT, status: "active" }),
  ...joinedDocs("beta", [phaseDoc({ id: "1", tasks: tasks("1") }), phaseDoc({ id: "2", tasks: tasks("2") })], { layout: RELEASE_LAYOUT }),
  ...joinedDocs("gamma", [phaseDoc({ id: "1", tasks: tasks("1") })], { layout: RELEASE_LAYOUT }),
};
export const ALPHAS_CLAUDE_MD = "---\nstatus: active\nneeds: [gamma]\n---\n";

// The needs above, once more. Without `by` the spec itself waits.
const WAITS: readonly { by?: string; for: string }[] = [{ by: "1", for: "beta 1" }, { by: "2", for: "alpha 1" }, { for: "gamma" }];

export type Files = ReadonlyMap<string, string>;
// "words alpha 1.2" and what they are.
export type Facts = Map<string, string>;

export function factsAt(files: Files): Facts {
  const facts: Facts = new Map(), read = (path: string): unknown => JSON.parse(files.get(path)!);
  for (const path of files.keys()) {
    const [, spec, id] = /^specs\/(\w+)\/(?:spec|(?:phases|questions)\/(\w+))\.json$/.exec(path) ?? [];
    if (!spec) continue;
    if (path.includes("/questions/")) {
      const { about, answer } = read(path) as QuestionDoc;
      facts.set(`answer ${about.replace("#", " ")} ${id}`, answer!.text);
    } else if (id) {
      const phase = read(path) as PhaseDoc;
      facts.set(`progress ${spec} ${id}`, progressOf(phase));
      for (const [term, is] of termsOf(phase)) facts.set(`words ${spec} ${id} ${term}`, is);
      for (const each of phase.tasks) facts.set(`words ${spec} ${id} ${each.id}`, each.text);
    } else {
      const { status } = read(path) as SpecDoc;
      if (status) facts.set(`status ${spec}`, status);
    }
  }
  const gamma = facts.get("status gamma");
  facts.set("progress gamma", gamma === "done" ? 'marked "done"' : facts.get("progress gamma 1")!);
  return facts;
}

// What a phase is for and what it waits for, each as one fact beside the words of its tasks.
const termsOf = ({ title, outcome, gate, needs, needsMerged = [], needsDeployed = [], sameFilesAs = [], why = {} }: PhaseDoc): [string, string][] =>
  [["title", title], ["outcome", outcome], ["gate", gate ?? "none"], ["waits", JSON.stringify([needs, needsMerged, needsDeployed, sameFilesAs, why])]];

function progressOf({ deployed, merges = [], tasks: all }: PhaseDoc): string {
  if (deployed) return "deployed";
  if (!all.every(({ done }) => done)) return "open";
  return all.every(({ id }) => merges.some((merge) => merge.tasks.includes(id))) ? "on main" : "finished";
}

// Whether a session at work on `phase` of alpha, or on all of it, has to hear when this moves.
export function concerns(fact: string, facts: Facts, phase: string | undefined): boolean {
  const [kind, spec, id] = fact.split(" ");
  const about = [spec, id].filter(Boolean).join(" "), isNeeded = WAITS.some((need) => need.for === about
    && (need.by === undefined || ((phase === undefined || phase === need.by) && facts.get(`progress alpha ${need.by}`) === "open")));
  if (spec !== "alpha") return isNeeded && kind !== "status";
  return kind === "status" || kind === "words" || phase === undefined || id === phase && kind === "answer" || isNeeded && kind === "progress";
}
