import { normalizePhaseHint, parseContextRequest } from "../context/request";

const PLANNING = ["idea", "prep", "create"] as const;
const MODES = ["resume", "execute", "update", "handoff", "status", "review", ...PLANNING] as const;
type PilotMode = typeof MODES[number];
export type PlanningMode = typeof PLANNING[number];

interface Target { kind: "local-pilot"; spec: string }
export type PlanningPilot = Target & { mode: PlanningMode; phase?: never; confirmed?: never };
export type FilePilot = PlanningPilot | (Target & { mode: "review"; phase?: never; confirmed?: never });
export type LocalPilot = FilePilot | (Target & { mode: Exclude<PilotMode, FilePilot["mode"]>; phase: string; confirmed?: boolean });

export const PILOT_MODES: ReadonlySet<string> = new Set(MODES);
const LOCAL_REPORTS = new Set(["doctor", "graph", "ready", "playbooks"]);
const LOCAL_LESSONS = new Set(["recall", "similar", "candidates"]);

export function isPlanningMode(mode: string): mode is PlanningMode {
  return PLANNING.some((name) => name === mode);
}

export function planningPilot(pilot: LocalPilot): pilot is PlanningPilot {
  return isPlanningMode(pilot.mode);
}

export function filePilot(pilot: LocalPilot): pilot is FilePilot {
  return pilot.mode === "review" || planningPilot(pilot);
}

export function isPilotMode(mode: string): mode is PilotMode {
  return PILOT_MODES.has(mode);
}

export function pilotModeRefusal(mode: string): string | undefined {
  if (isPilotMode(mode)) return undefined;
  return `${mode || "mode"} unavailable in local-pilot; full interactive parity remains pending`;
}

export function pilotPackMode(pilot: LocalPilot): "execute" | "status" | "resume" | FilePilot["mode"] {
  if (filePilot(pilot)) return pilot.mode;
  if (pilotAllows(pilot, "implement")) return "execute";
  return pilot.mode === "status" ? "status" : "resume";
}

export function pilotContextArgs(pilot: LocalPilot): string[] {
  return filePilot(pilot) ? [pilot.mode, pilot.spec] : [pilotPackMode(pilot), pilot.spec, pilot.phase];
}

export function pilotSteps(pilot: LocalPilot): string {
  if (pilot.mode === "review") return "Follow native-entry.md → Local review and review.md. Whole-spec council first, then all five independent lenses. No implementation.";
  if (planningPilot(pilot)) return `Follow ${pilot.mode}.md locally. Preserve approval stops and skip implementation.`;
  if (pilot.mode === "status") return "Print only the status table and summary, then stop.";
  if (pilot.mode === "resume") return pilot.confirmed
    ? "Follow resume.md Stage B with this pack. Stop after loading for context-only requests."
    : "Stage A only. Stop for user confirmation before Stage B.";
  if (pilot.mode === "update") return "Update the named phase locally. Stop after reporting progress.";
  if (pilot.mode === "handoff") return "Complete local reflection, validation and commit. Stop at the restricted handoff.";
  return "Follow execute.md locally. Honor approval stops. Check native feedback and use explicit recall and doctor.";
}

export function pilotCommandRefusal(argv: readonly string[], pilot: LocalPilot): string | undefined {
  const [name, ...args] = argv;
  if (!isPilotMode(pilot.mode) || (pilot.confirmed && pilot.mode !== "resume")) return "invalid local-pilot mode or confirmation";
  if (filePilot(pilot)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pilot.spec) || pilot.phase !== undefined) return "invalid local-pilot planning slug or phase";
    if (name === "context") {
      return args.length === 2 && args[0] === pilot.mode && args[1] === pilot.spec ? undefined : "local-pilot requires its exact mode and target";
    }
  }
  if (planningPilot(pilot)) {
    if (name === "list" && args[0] === "table" && args.slice(1).every((word) => word.trim() && !word.startsWith("-"))) return undefined;
    if (name === "graph" && args[0] === "files" && args.length > 1 && args.slice(1).every((path) => path.trim())) return undefined;
    if (name === "graph" && args[0] === "suggest" && args[1] === pilot.spec && args.length === 2) return undefined;
    if (pilot.mode === "idea" && name === "doctor" && args.length !== 1) return "local-pilot idea doctor checks only its backlog file";
  }
  if (name === "context") {
    const request = parseContextRequest(args, (name) => name === pilot.spec);
    if (request.mode === pilotPackMode(pilot) && request.name === pilot.spec && request.hint
      && normalizePhaseHint(request.hint) === pilot.phase) return undefined;
    return "context unavailable in local-pilot without its bound mode, explicit spec and exact phase";
  }
  if (name === "settings" && args.length === 0) return undefined;
  if (name === "gates" && validGates(args, pilot)) return undefined;
  if (name === "doctor" && args[0] === pilot.spec && args.length === 3 && args[1] === "--file" && args[2]) return undefined;
  if (name && LOCAL_REPORTS.has(name) && args[0] === pilot.spec && args.length === 1) return undefined;
  if (name === "lessons" && args[0] && LOCAL_LESSONS.has(args[0]) && (args[0] === "candidates" || args[1]?.trim())) return undefined;
  if (pilotAllows(pilot, "progress") && localWrite(name, args, pilot)) return undefined;
  return `${name || "command"} unavailable in local-pilot for ${pilot.mode}; ownership, allocation, deployment, publication, launches and cleanup remain disabled`;
}

function validGates(args: string[], pilot: LocalPilot): boolean {
  if (args[0] === "--name") return args.length > 1 && args.slice(1).every((name) => name.trim() && !name.startsWith("-"));
  return args.length === 1 && args[0] === pilot.spec;
}

export function pilotAllows(pilot: LocalPilot, operation: string): boolean {
  const executing = pilot.mode === "execute" || (pilot.mode === "resume" && pilot.confirmed === true);
  switch (operation) {
    case "implement": return executing;
    case "progress": return executing || pilot.mode === "handoff" || pilot.mode === "update";
    case "commit": return filePilot(pilot) || pilotAllows(pilot, "progress");
    case "planning": return planningPilot(pilot);
    case "review": return pilot.mode === "review";
    case "hooks":
    default: return false;
  }
}

function localWrite(name: string | undefined, args: string[], pilot: LocalPilot): boolean {
  const [action, first, second, ...tail] = args;
  if (name === "lessons") {
    return action === "add" && !!first && !first.startsWith("-") && second === pilot.spec && optionalFlag(tail, "--summary");
  }
  if (name !== "phase" || first !== pilot.spec || second !== pilot.phase) return false;
  const [value, ...flags] = tail;
  if (action === "note") return (value === "--clear" && !flags.length) || (value === "--file" && flags.length === 1 && !!flags[0]);
  if (!value?.trim() || value.startsWith("--")) return false;
  if (action === "tick") return optionalFlag(flags, "--evidence");
  if (action === "park") return optionalFlag(flags, "--recommend");
  return action === "unpark" && !flags.length;
}

function optionalFlag(args: string[], flag: string): boolean {
  return args.length === 0 || (args.length === 2 && args[0] === flag && !!args[1]?.trim());
}

export function pilotJoinedRefusal(spec: string): string {
  return `${spec} is on the board; a Codex pilot can't write it yet`;
}
