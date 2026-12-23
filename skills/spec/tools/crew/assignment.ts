import { normalizePhaseHint, parseContextRequest } from "../context/request";

// What a crew's worker was sent to do, as the first commands of its session need it.
export interface Assignment {
  spec: string;
  phase: string;
  cwd: string;
  // Whose crew sent it.
  person: string;
  // That crew works on this spec alone.
  ofSpecCrew: boolean;
  // As its folder and its phase stood when it was sent.
  branch?: string;
  head?: string;
  progress?: string;
  // The edits in its folder are its own then.
  hasClaimed: boolean;
  // Whether a session is an ended worker of the same phase in the same folder.
  ended(session: string): boolean;
}

// The phase a session's first commands are about. They run before it has a claim.
export function startsOn(args: readonly string[]): { spec: string; phase?: string } | undefined {
  const [command, action, spec, phase] = args;
  if (command === "context") {
    const { mode, name, hint } = parseContextRequest(args.slice(1), () => true);
    return mode === "execute" && name && hint ? { spec: name, phase: normalizePhaseHint(hint) } : undefined;
  }
  if (args.length === 2 && command === "join" && action) return { spec: action };
  const isPlacing = (command === "trees" && action === "place") || (command === "claim" && action === "take");
  return args.length === 4 && isPlacing && spec && phase ? { spec, phase } : undefined;
}
