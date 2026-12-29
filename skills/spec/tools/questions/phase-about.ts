import { withoutUndefined } from "../core/read-fields";

interface PhaseAbout {
  spec: string;
  phase: string;
  task?: string;
}

const PHASE_ABOUT = /^([^#\s]+)#([^:\s]+)(?::(\S+))?$/;

export function aboutPhase(spec: string, phase: string, task?: string): string {
  return `${spec}#${phase}${task ? `:${task}` : ""}`;
}

export function aboutOf(about: string): PhaseAbout | undefined {
  const match = PHASE_ABOUT.exec(about);
  if (!match?.[1] || !match[2]) return undefined;
  return withoutUndefined({ spec: match[1], phase: match[2], task: match[3] });
}
