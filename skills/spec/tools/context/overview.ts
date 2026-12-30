import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import type { CrewJob } from "./crew-delivery";
import type { ExecuteJob } from "./execute-job";
import { guideFile, SUB_COMMANDS } from "./request";
import type { SavedPack } from "./worker-result";

// What a phase's session gets, once its pack is there.
export interface PhaseWorkflow {
  job: ExecuteJob;
  pack: string;
  // An assigned worker's pack is always kept in a file.
  saved?: SavedPack;
}

// What whoever asks about a crew gets, beside the briefing it stands in.
export interface CrewWorkflow {
  crew: CrewJob;
  pack: string;
}

export type Workflow = PhaseWorkflow | CrewWorkflow;

export interface WorkflowEntry {
  // Says which work can go on. The answer, if any, stands in place of the phase's pack.
  onWorkflow?(mode: string, workflow?: Workflow): string | undefined | void;
}

export function openingOf(markdown: string): string | undefined {
  const paragraphs: string[] = [];
  const other = () => "other ";
  const markup = () => "\0";
  const blocks = Bun.markdown.render(markdown, {
    heading(text, { level }) {
      if (level === 1 && text.trim()) return "title ";
      return level === 2 && text === "Overview" ? "overview " : "heading ";
    },
    paragraph(text) {
      if (!text.trim() || text.includes("\0")) return other();
      paragraphs.push(text.trim());
      return "paragraph ";
    },
    blockquote: other, code: other, list: other, hr: other, table: other,
    html: markup, strong: markup, emphasis: markup, link: markup, image: markup, codespan: markup, strikethrough: markup,
  });
  const opening = /^title overview paragraph (paragraph )?(?:heading|title) /.exec(blocks);
  if (!opening || blocks.indexOf("overview ") !== blocks.lastIndexOf("overview ")) return;
  return paragraphs.slice(0, opening[1] ? 2 : 1).join("\n\n");
}

// What a mode needs beside its own guide, from the first step on.
// Create's templates are missing here: all of it is more than Claude shows, and nobody writes before the phases are agreed.
// Handoff reads update.md itself, when there is work to record. Both are more than Claude shows.
const BESIDE_ITS_GUIDE: Record<string, readonly string[]> = {
  prep: ["references/send.md"],
  create: ["references/phases.md", "references/send.md"],
  review: ["references/specialists.md"],
  update: ["references/send.md"],
};

// Of every mode but execute and oversee-crew, whose job decides it.
export function procedureOf(mode: string): string[] {
  return [guideFile(mode), ...BESIDE_ITS_GUIDE[mode] ?? []];
}

export function withWorkflow(said: string, skill: string, mode: string, { execution, room = Infinity }: { execution?: string; room?: number } = {}): string {
  if (!SUB_COMMANDS.has(mode)) return said;
  const pointer = `Workflow: ${mode}. Follow ${join(skill, guideFile(mode))}.`;
  if (execution) return paragraphs([pointer, execution, said]);
  const files = procedureOf(mode).map(file => join(skill, file)), blocks = guidesBeside(said, files);
  const answer = (count: number) => paragraphs([pointer, deliveryCheck(files, count), said, ...blocks.slice(0, count)]);
  return answer(mostThatFit(files.length, count => answer(count).length <= room));
}

const paragraphs = (parts: readonly string[]) => parts.filter(Boolean).join("\n\n");

// How many of the files, from the first on, can stand in the answer. The others are only named there.
export function mostThatFit(files: number, fits: (count: number) => boolean): number {
  let count = files;
  while (count > 0 && !fits(count)) count--;
  return count;
}

// What was already read stays in the answer, because asking again may not show it again.
function guidesBeside(said: string, files: readonly string[]): string[] {
  try {
    return files.map(wholeGuide);
  } catch (cause) {
    throw Error(paragraphs([cause instanceof Error ? cause.message : String(cause), said]), { cause });
  }
}

function deliveryCheck(files: readonly string[], shown: number): string {
  const listed = (some: readonly string[]) => some.map(file => `- ${file}`).join("\n");
  return paragraphs([
    shown < files.length ? `These files did not fit. Read them whole before you act:\n${listed(files.slice(shown))}` : "",
    shown > 0 ? `The ${shown === files.length ? "whole " : ""}procedure is below, in one \`<procedure>\` block for each of these files:\n${listed(files.slice(0, shown))}
Work from the blocks and resolve a link from the file its block names.` : "",
    "If a notice says that this answer was cut or saved to a file, or a block is incomplete, recover the answer from there and read these files whole before you act. A cut in the middle leaves every tag in place.",
  ]);
}

export function wholeGuide(file: string): string {
  const text = readTextIfExists(file)?.trim();
  if (!text) throw Error(`Stop before you change, claim or delegate anything. The procedure is incomplete: ${file} is missing or empty. Start a fresh session with the complete plugin.`);
  return `<procedure file="${file}">\n${text}\n</procedure>`;
}
