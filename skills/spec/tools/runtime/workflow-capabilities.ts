import { normalizePhaseHint, parseContextRequest } from "../context/request";

const MODES = ["resume", "execute", "update", "handoff", "status"] as const;
type PilotMode = typeof MODES[number];

export interface LocalPilot {
  kind: "local-pilot";
  mode: PilotMode;
  confirmed?: boolean;
  spec: string;
  phase: string;
}

export const PILOT_MODES: ReadonlySet<string> = new Set(MODES);
const LOCAL_REPORTS = new Set(["doctor", "graph", "ready", "playbooks"]);
const LOCAL_LESSONS = new Set(["recall", "similar", "candidates"]);
const PLANNING = new Set(["idea", "prep", "create"]);

export function isPilotMode(mode: string): mode is PilotMode {
  return PILOT_MODES.has(mode);
}

export function pilotModeRefusal(mode: string): string | undefined {
  if (isPilotMode(mode)) return undefined;
  const pending = PLANNING.has(mode) ? "local planning" : mode === "review" ? "review delegation" : "full interactive parity";
  return `${mode || "mode"} unavailable in local-pilot; ${pending} remains pending`;
}

export function pilotPackMode(pilot: LocalPilot): "execute" | "status" | "resume" {
  if (pilotAllows(pilot, "implement")) return "execute";
  return pilot.mode === "status" ? "status" : "resume";
}

export function pilotSteps(pilot: LocalPilot): string {
  if (pilot.mode === "status") return "Print only the status table and summary, then stop.";
  if (pilot.mode === "resume" && !pilot.confirmed) return "Stage A only. Stop for user confirmation before Stage B.";
  if (pilot.mode === "update") return "Update the named phase locally. Stop after reporting progress.";
  if (pilot.mode === "handoff") return "Complete local reflection, validation and commit. Stop at the restricted handoff.";
  return "Follow execute.md locally. Honor approval stops. " +
    (pilotAllows(pilot, "hooks") ? "Check hook feedback." : "Automatic hooks are pending: use explicit recall and doctor.");
}

export function pilotCommandRefusal(argv: readonly string[], pilot: LocalPilot): string | undefined {
  const [name, ...args] = argv;
  if (!isPilotMode(pilot.mode) || (pilot.confirmed && pilot.mode !== "resume")) return "invalid local-pilot mode or confirmation";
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
    case "progress":
    case "commit": return executing || pilot.mode === "handoff" || pilot.mode === "update";
    case "planning":
    case "review":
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
