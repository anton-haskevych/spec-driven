import type { BoardInputs } from "../../board/inputs";
import { childLines, sectionLines } from "../../core/markdown-sections";
import type { Result } from "../../core/result";
import type { AtWork } from "../../crew/at-work";
import { closedWork } from "../../crew/closed-work";
import type { CrewDeps } from "../../crew/deps";
import { askCodex, awaitedWork, heldWork, readRecords, readUnlanded, type ProjectRecords } from "../../crew/held-work";
import { claimHold } from "../../crew/holds";
import type { UnlandedPhase } from "../../crew/landed-work";
import { uninspected } from "../../crew/plan-inspection";
import { workersOf } from "../../crew/read-workers";
import { reservationOf } from "../../crew/reservations-document";
import { decidedIn } from "../../crew/retirement";
import { sentForIn } from "../../crew/review-launches";
import { inspectionIn, parseRunFile } from "../../crew/run-state";
import { boardScope, openSpecRuns } from "../../crew/scope";
import type { CodexReading } from "../../crew/worker-facts";
import type { CrewLaunchRequest } from "./launch-session";
import { startCheck, type AskingCrew, type Checked, type SelectionWorld, type Work } from "./start-check";

export type ObserveBoard = () => Promise<Result<BoardInputs>>;

function answered(text: string, work: Work, question: string, notes: readonly string[]) {
  const lines = sectionLines(text, "Questions");
  return lines.some((line, i) => {
    const q = /^- \[(\w+)\] (\S+) (\S+) · asked \S+ · "(.+?)"(?: · recommend .*)?$/.exec(line);
    if (!q || q[2] !== work.spec || q[3] !== work.phase || q[4] !== question) return false;
    const answers = childLines(lines, i).filter(l => /^\s+- answer /.test(l));
    const a = answers.length === 1 && /^\s+- answer (\S+) \((.+)\): "(.+)"$/.exec(answers[0]!);
    return !!a && notes.includes(a[2] + " answered " + q[1] + " at " + a[1] + ': "' + a[3] + '"');
  });
}

function crewIn(text: string, root: string, deps: CrewDeps): Result<AskingCrew> {
  const runs = openSpecRuns(root, deps.runner);
  if (!runs.ok) return { ok: false, reason: "cannot read the crew runs: " + runs.reason };
  const run = parseRunFile(text);
  const { spec } = run;
  return { ok: true, value: {
    run, stoodDown: decidedIn(text).stoodDown, sentFor: sentForIn(text),
    scope: world => spec ? { spec } : boardScope(runs.value, world.layouts),
    unread: world => spec ? uninspected(inspectionIn(text), world, spec) : [],
    passesOnAnswer: (work, question, notes) => answered(text, work, question, notes),
  } };
}

// The check before a launch, from the run file and the reservations.
export function launchCheck(root: string, deps: CrewDeps, request: CrewLaunchRequest, observe: ObserveBoard) {
  const check = startCheck({ root, deps, request });
  const held = (reason: string) => request.spec + " " + request.target + " held · " + reason;
  return async (text: string, repository: string, key?: string, placed?: string, bound = false): Promise<Checked> => {
    const read = await observe();
    const crew = crewIn(text, root, deps);
    if (!crew.ok) return held(crew.reason);
    const checked = check(read, crew.value, placed);
    if (typeof checked === "string") return checked;
    const records = readRecords(repository);
    if (typeof records === "string") return held(records);
    if (key && !records.workers.some(row => row.state === (bound ? "outcome-unknown" : "starting") && row.reservation.launchKey === key))
      return held("the reservation of this launch changed");
    const others = { ...records, workers: records.workers.filter(row => reservationOf(row).launchKey !== key) };
    const unlanded = readUnlanded(deps, { projectDir: root, repository, records: others, world: checked.world, specs: [request.spec] });
    const decide = (codex: readonly CodexReading[]) => checked.decide(atWork({ text, repository, others, unlanded, world: checked.world, codex }, deps));
    const first = decide([]);
    if (typeof first !== "string") return first;
    const codex = await askCodex(deps, repository, others);
    return codex.length ? decide(codex) : first;
  };
}

interface Records { text: string; repository: string; others: ProjectRecords; unlanded: readonly UnlandedPhase[]; world: SelectionWorld; codex: readonly CodexReading[] }

function atWork({ text, repository, others, unlanded, world, codex }: Records, deps: CrewDeps): AtWork {
  const { holds, readings } = heldWork(deps, repository, others, codex, world.claims);
  return { holds, unlanded, claims: world.claims.map(claim => claimHold(claim, readings)), awaited: awaitedWork(holds, others, unlanded),
    closed: { ...closedWork(workersOf(repository), unlanded), ...decidedIn(text) } };
}
