import { waitDetail } from "../core/wait-reasons";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { Task } from "../plan/docs/phase-doc";
import { waitsForRelease } from "../plan/docs/release-checks";
import { shipsAloneIn } from "../plan/docs/spec-branch-rules";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { SpecLayout } from "../pr/groups";
import type { Hold } from "./holds";
import { digest } from "../core/digest";

// What the overseer last read of each open phase. A pick waits when its tasks, waits or release changed since.
// A person has to read wording: "test the preview" can run on the branch, "check the published version" cannot.

export interface PlanView {
  previousCut?: import("../plan/docs/spec-doc").SpecBranch;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
}

export interface Uninspected {
  phase: string;
  changed: string[];
}

type Inputs = ReadonlyMap<string, string>;

export interface Inspection {
  // Who directs the crew now. Somebody new reads again what names a release.
  reader: string;
  // What a tick saved last. Only this file knows its text.
  note?: string;
}

interface Records {
  reader?: string;
  phases: ReadonlyMap<string, Inputs>;
}

const READER = "controller ";
const NAMES_A_RELEASE = /\b(?:merg(?:e[sd]?|ing)|releas\w*|deploy\w*|publish\w*|production|installed)\b/i;

const short = (value: unknown) => digest(value).slice(0, 8);

export function uninspected({ reader, note }: Inspection, view: PlanView, spec: string): Uninspected[] {
  const records = readRecords(note);
  const takenOver = records?.reader !== short(reader);
  return openPhases(view, spec).filter(isPickable).flatMap((phase) => {
    const inputs = inputsOf(view, spec, phase);
    const seen = records?.phases.get(phase.id);
    const naming = takenOver || !seen ? namesRelease(view, spec, phase) : [];
    const changed = seen ? difference(seen, inputs) : records && !naming.length ? [...inputs].filter(([, value]) => value).map(show) : [];
    const lines = [...new Set([...changed, ...naming])];
    return lines.length ? [{ phase: phase.id, changed: lines }] : [];
  });
}

// One line for the overseer: what to read and the code that accepts exactly that.
export function inspectionLine(seen: Inspection, view: PlanView, spec: string, holds: readonly Hold[]): string | undefined {
  const waiting = unassigned(uninspected(seen, view, spec), spec, holds);
  if (!waiting.length) return undefined;
  const phases = waiting.map(({ phase, changed }) => `${phase}: ${changed.join("; ")}`).join(" · ");
  return `Read before it starts: ${spec} ${phases}. A check that needs this work merged, published or deployed can't sit in the phase that ships it. If the plan is sound: crew tick ${spec} --inspected ${codeOf(seen, view, spec, waiting)}. Else correct it: crew direct, plan revise ${spec}`;
}

// A normal tick records every phase with nothing to read, and with the right code the ones the overseer read.
export function recordInspection(seen: Inspection, view: PlanView, spec: string, holds: readonly Hold[], code?: string): { note: string; problem?: string } {
  const waiting = uninspected(seen, view, spec);
  const shown = unassigned(waiting, spec, holds);
  const accepted = code !== undefined && shown.length > 0 && code === codeOf(seen, view, spec, shown);
  const problem = code !== undefined && !accepted ? `--inspected ${code} no longer matches the plan. ${shown.length ? "Read what changed below" : "Nothing waits to be read"}` : undefined;
  const unread = new Set(waiting.filter((item) => !accepted || !shown.includes(item)).map(({ phase }) => phase));
  const seenBefore = readRecords(seen.note)?.phases;
  const rows = openPhases(view, spec).flatMap((phase) => {
    const inputs = inputsOf(view, spec, phase);
    if (!unread.has(phase.id)) return [row(phase.id, digests(inputs))];
    // Keeping the old row keeps the difference. A row with none waits only for its wording, so it goes.
    const before = seenBefore?.get(phase.id);
    return before && difference(before, inputs).length ? [row(phase.id, before)] : [];
  });
  return { note: [READER + short(seen.reader), ...rows].join("\n"), problem };
}

// An assigned phase can't be picked, and its worker may still be editing its tasks.
function unassigned(waiting: readonly Uninspected[], spec: string, holds: readonly Hold[]): Uninspected[] {
  return waiting.filter(({ phase }) => !holds.some(({ target }) => target.kind === "execute" && target.spec === spec && target.id === phase));
}

function codeOf({ reader }: Inspection, view: PlanView, spec: string, waiting: readonly Uninspected[]): string {
  const ids = new Set(waiting.map(({ phase }) => phase));
  return short([reader, openPhases(view, spec).filter(({ id }) => ids.has(id)).map((phase) => [phase.id, ...inputsOf(view, spec, phase)])]);
}

// A release check starts only when somebody names it, and it already waits for what it checks.
const isPickable = ({ code, edges }: PhaseState) => code || !waitsForRelease(edges);

function openPhases({ states }: PlanView, spec: string): PhaseState[] {
  return states.get(spec)?.phases.filter((phase) => !phase.done && !phase.deployed) ?? [];
}

// Done tasks stay in, so finishing one is not a change.
function inputsOf({ layouts, phaseTasks, previousCut }: PlanView, spec: string, phase: PhaseState): Inputs {
  const { edges } = phase;
  const explain = (ref: string) => ref + waitDetail(phase, ref);
  const group = edges.pr ?? DEFAULT_PR_GROUP;
  const lane = layouts.get(spec)?.groups.get(group);
  return new Map([
    ["needs", edges.needs.map(explain).join(", ")],
    ["needs-merged", edges.needsMerged.map(explain).join(", ")],
    ["needs-deployed", edges.needsDeployed.map(explain).join(", ")],
    ["same-files-as", edges.sameFilesAs.join(", ")],
    ["gate", phase.gate ?? ""],
    ["ships", phase.code ? `in ${group}${lane?.shipsAlone || shipsAloneIn(previousCut, group) ? ", alone" : ""}` : "no code"],
    ...(phaseTasks?.(spec, phase.id) ?? []).map((task): [string, string] => [task.id, task.text]),
  ]);
}

function namesRelease({ phaseTasks }: PlanView, spec: string, phase: PhaseState): string[] {
  return (phaseTasks?.(spec, phase.id) ?? []).filter((task) => !task.done && NAMES_A_RELEASE.test(task.text)).map(({ id, text }) => show([id, text]));
}

function difference(seen: Inputs, now: Inputs): string[] {
  const changed = [...now].filter(([key, value]) => seen.get(key) !== short(value)).map(show);
  return [...changed, ...[...seen.keys()].filter((key) => !now.has(key)).map((key) => `${key} dropped`)];
}

const show = ([key, value]: [string, string]) => `${key} ${value || "none"}`;
const digests = (inputs: Inputs): Inputs => new Map([...inputs].map(([key, value]) => [key, short(value)]));
const row = (phase: string, inputs: Inputs) => [`- ${phase}`, ...[...inputs].map(([key, value]) => `${key}=${value}`)].join(" ");

function readRecords(note: string | undefined): Records | undefined {
  if (!note) return undefined;
  const lines = note.split("\n");
  const phases = lines.filter((line) => line.startsWith("- ")).map((line): [string, Inputs] => {
    const [phase = "", ...pairs] = line.slice(2).split(" ");
    return [phase, new Map(pairs.map((pair): [string, string] => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]))];
  });
  return { reader: lines.find((line) => line.startsWith(READER))?.slice(READER.length), phases: new Map(phases) };
}
