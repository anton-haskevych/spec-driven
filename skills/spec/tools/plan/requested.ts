import { approvalTask } from "../core/gate";
import { linesOutsideFences } from "./deliverables";
import type { PhaseDoc, Task } from "./docs/phase-doc";

// What the user asked for by name, by its label: `- [D1] Compare both readers` in the guide. A task that delivers it carries [D1].
export type Requests = Readonly<Record<string, string>>;
export interface ReadRequests { requests: Requests; problems: string[] }
// `promised`: what a reviewed change newly covers. It has to be covered in the end, also when a part of the change is left out.
export interface SpecRequests { spec: string; requests: Requests; promised: string[] }

type Tasks = readonly { tasks: readonly Pick<Task, "text" | "gate">[] }[];

const SECTION = /^#{1,2}\s/;
const REQUESTED = /^##\s+requested deliverables\s*$/i;
const ITEM = /^(?:[-*+]|\d+[.)])\s/;
const REQUEST = /^[-*+]\s+\[(D[1-9]\d*)\]\s+(\S.*?)\s*$/;
const LABEL = /\[(D[1-9]\d*)\]/g;

export function readRequested(guide: string): ReadRequests {
  const lines = guide.split("\n"), requests: Record<string, string> = {}, problems: string[] = [];
  let inside = false;
  for (const line of linesOutsideFences(lines).map((index) => lines[index] ?? "")) {
    if (SECTION.test(line)) inside = REQUESTED.test(line);
    if (!inside || !ITEM.test(line)) continue;
    const [, id, words] = REQUEST.exec(line) ?? [];
    if (!id || !words) problems.push(`Requested deliverables: write "${line.trim()}" as "- [D1] <the result>"`);
    else if (Object.hasOwn(requests, id)) problems.push(`Requested deliverables: [${id}] stands there twice`);
    else requests[id] = words;
  }
  return { requests, problems };
}

// A line that only one side has is new there, or the other side took it out since they `parted`. A side that can't be read
// whole takes nothing out.
export function mergeRequests(parted: Requests, sides: readonly [ReadRequests, ReadRequests]): Requests {
  const removed = (id: string) => Object.hasOwn(parted, id) && sides.some(({ requests, problems }) => !problems.length && !Object.hasOwn(requests, id));
  const [here, there] = sides;
  return Object.fromEntries(Object.entries({ ...there.requests, ...here.requests }).filter(([id]) => !removed(id)));
}

// Finished tasks count wherever they are: they delivered it. An approval or a bare label delivers nothing.
function coveredBy(phases: Tasks): Set<string> {
  const delivering = phases.flatMap(({ tasks }) => tasks).filter((task) => !approvalTask(task) && /[\p{L}\p{N}]/u.test(task.text.replace(LABEL, "")));
  return new Set(delivering.flatMap(({ text }) => labelsIn(text)));
}

export const labelsIn = (text: string): string[] => [...text.matchAll(LABEL)].map(([, id]) => id!);

export function uncovered(requests: Requests, phases: Tasks): string[] {
  const covered = coveredBy(phases);
  return Object.keys(requests).filter((id) => !covered.has(id));
}

export function newlyCovered(requests: Requests, before: Tasks, after: Tasks): string[] {
  const missing = new Set(uncovered(requests, after));
  return uncovered(requests, before).filter((id) => !missing.has(id));
}

// What stood uncovered before stays nobody's fault.
export function lostRequests({ requests, promised = [] }: { requests: Requests; promised?: readonly string[] }, before: Tasks, after: Tasks): string | undefined {
  const old = new Set(uncovered(requests, before));
  const lost = uncovered(requests, after).filter((id) => !old.has(id) || promised.includes(id));
  if (!lost.length) return;
  return `No task would deliver what was asked for: ${named(requests, lost)}. Put the label on another task that delivers it first. `
    + "If the user dropped the request, record that, take it out of Requested deliverables in the spec's CLAUDE.md and publish it, then try again";
}

export const named = (requests: Requests, ids: readonly string[]): string => ids.map((id) => `[${id}] ${requests[id]}`).join(" · ");

export function readRequests(value: unknown): Requests | undefined {
  const entries = typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : undefined;
  return entries?.every((entry): entry is [string, string] => typeof entry[1] === "string") ? Object.fromEntries(entries) : undefined;
}
