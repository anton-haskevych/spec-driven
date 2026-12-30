import { readFileSync } from "node:fs";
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

// The modes whose whole procedure arrives at the start, beside execute and oversee-crew, whose job decides it. The others name their guide
// and open it later.
// Create's templates are missing here: all of it is more than Claude shows, and nobody writes before the phases are agreed.
const WHOLE_PROCEDURE: Record<string, readonly string[]> = {
  prep: ["prep.md", "references/send.md"],
  create: ["create.md", "references/phases.md", "references/send.md"],
  review: ["review.md", "references/specialists.md"],
  babysit: ["babysit.md"],
};

export function withWorkflow(said: string, skill: string, mode: string, execution?: string): string {
  if (!SUB_COMMANDS.has(mode)) return said;
  const pointer = `Workflow: ${mode}. Follow ${join(skill, guideFile(mode))}.`;
  if (execution) return [pointer, execution, said].filter(Boolean).join("\n\n");
  const parts = WHOLE_PROCEDURE[mode]?.map(file => join(skill, file));
  const answer = parts ? [pointer, deliveryCheck(parts), said, ...parts.map(wholeGuide)] : [pointer, openingIn(skill, mode), said];
  return answer.filter(Boolean).join("\n\n");
}

function openingIn(skill: string, mode: string): string | undefined {
  try {
    return openingOf(readFileSync(join(skill, guideFile(mode)), "utf8"));
  } catch {
    return undefined;
  }
}

function deliveryCheck(files: readonly string[]): string {
  return `The whole procedure is below, in one \`<procedure>\` block for each of these files:\n${files.map(file => `- ${file}`).join("\n")}
Work from the blocks and resolve a link from the file its block names. If a notice says that this answer was cut or saved to a file, or a block is incomplete, read these files whole before you act. A cut in the middle leaves every tag in place.`;
}

export function wholeGuide(file: string): string {
  const text = readTextIfExists(file)?.trim();
  if (!text) throw Error(`Stop before you register, claim or delegate. The procedure is incomplete: ${file} is missing or empty. Start a fresh session with the complete plugin.`);
  return `<procedure file="${file}">\n${text}\n</procedure>`;
}
