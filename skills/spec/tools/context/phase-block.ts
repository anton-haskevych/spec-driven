import { posix } from "node:path";
import type { PhaseState } from "../core/spec-state";
import { fileBlock } from "./text";

const PHASE_ENTRY_LIMIT = 8000;

const tasksFit = (end?: number) => end !== undefined && end <= PHASE_ENTRY_LIMIT;

export function phaseDelivered({ entry, liveTasks }: PhaseState, worker: boolean): boolean {
  if (worker && liveTasks?.lines) return liveTasks.prose !== undefined;
  return entry !== undefined && (!liveTasks || tasksFit(liveTasks.end));
}

export function phaseBlock(phase: PhaseState, worker = false): string {
  const { id, pointer, entry, liveTasks, code, gate, playbook } = phase;
  const metadata = [`Phase ${id}`, phase.work ?? (code ? "code" : "no code"), gate && `gate ${gate}`, playbook && `playbook ${playbook}`];
  const location = liveTasks ? `${pointer} (prose only)` : pointer;
  const lines = ["### Phase entry", metadata.filter(Boolean).join(" · ")];
  if (worker && liveTasks?.lines) {
    lines.push("Complete live tasks — " + liveTasks.record, ...liveTasks.lines);
    if (entry && pointer.endsWith("/plan.md")) lines.push(...supplements(pointer, entry));
    lines.push(fileBlock(liveTasks.prose, Infinity, location));
    return lines.join("\n");
  }
  if (liveTasks) {
    const delivered = tasksFit(liveTasks.end);
    lines.push(delivered
      ? `Complete live tasks — ${liveTasks.record}`
      : `Stop until you obtain the effective tasks for ${liveTasks.record}, including queued edits.`);
  }
  if (entry && pointer.endsWith("/plan.md")) lines.push(...supplements(pointer, entry));
  lines.push(fileBlock(entry, worker ? Infinity : PHASE_ENTRY_LIMIT, location));
  return lines.join("\n");
}

function supplements(pointer: string, entry: string): string[] {
  const folder = posix.dirname(pointer);
  const paths = new Set<string>();
  Bun.markdown.render(entry, {
    link(label, { href }) {
      const path = posix.join(folder, href.split("#")[0] ?? "");
      if (path !== pointer && path.startsWith(folder + "/") && path.endsWith(".md") && !/^(?:\/|\w+:)/.test(href)) paths.add(path);
      return label;
    },
  });
  if (!paths.size) return [];
  const names = [...paths].join(", ");
  return [`Linked supplements — ${names.length <= 500 ? names : "inspect links in " + pointer}. Read those required for this phase.`];
}
