import { parseArgs } from "node:util";
import type { CrewDeps } from "../../crew/deps";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { answer, ask } from "../../crew/run-notes";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";

// What waits for a person and is on no board: a parked phase of a spec in files, a session that is stuck, a ship mode.
// A phase that is named starts nobody until the answer is here.

export const ASK_USAGE = 'crew ask [--spec <spec>] "<question>" [--about <spec> [--phase <phase>]]';
export const ANSWER_USAGE = 'crew answer [--spec <spec>] <number> "<their words>"';

export function askForCrew(args: readonly string[], crews: ProjectCrews, deps: CrewDeps): string {
  const given = parse(args);
  const { spec, about, phase, words: [text, ...extra] } = given ?? { words: [] };
  if (!text?.trim() || extra.length || (phase !== undefined && about === undefined)) return `usage: ${ASK_USAGE}`;
  const run = crewOn(crews.store.read(), crews, spec);
  if (!run) return `crew ask: ${NO_CREW}`;
  const asked = ask(crews.hub, ownSessionId(deps.env) ?? "", run.id, { text, ...(about && { spec: about }), ...(phase && { phase }) }, deps.now().getTime());
  return asked.ok ? `Question ${asked.value} saved. When they answered: crew answer${spec ? ` --spec ${spec}` : ""} ${asked.value} "<their words>"` : `crew ask: ${asked.reason}`;
}

export function answerForCrew(args: readonly string[], crews: ProjectCrews, deps: CrewDeps): string {
  const { spec, about, phase, words: [number, words, ...extra] } = parse(args) ?? { words: [] };
  if (!number || !/^\d+$/.test(number) || !words?.trim() || extra.length || about || phase) return `usage: ${ANSWER_USAGE}`;
  const run = crewOn(crews.store.read(), crews, spec);
  if (!run) return `crew answer: ${NO_CREW}`;
  const saved = answer(crews.hub, ownSessionId(deps.env) ?? "", run.id, Number(number), words, deps.now().getTime());
  return saved.ok ? `Question ${number} is answered` : `crew answer: ${saved.reason}`;
}

const NO_CREW = "there is no such crew. Look with crew overseer";

function parse(args: readonly string[]): { spec?: string; about?: string; phase?: string; words: string[] } | undefined {
  const text = { type: "string" } as const;
  try {
    const { values: { spec, about, phase }, positionals } = parseArgs({ args: [...args], options: { spec: text, about: text, phase: text }, allowPositionals: true, strict: true });
    if ([spec, about].some((name) => name !== undefined && !SPEC_NAME.test(name))) return undefined;
    return { ...(spec && { spec }), ...(about && { about }), ...(phase && { phase }), words: positionals };
  } catch {
    return undefined;
  }
}
