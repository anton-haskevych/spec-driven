import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readTextIfExists } from "../core/files";
import { guideFile, SUB_COMMANDS } from "./request";

export interface WorkflowEntry {
  onWorkflow?(mode: string): void;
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

// The modes whose whole procedure arrives at the start. The others name their guide and open it later.
// Create's templates are missing here: all of it is more than Claude shows, and nobody writes before the phases are agreed.
const WHOLE_PROCEDURE: Record<string, readonly string[]> = {
  prep: ["prep.md", "references/send.md"],
  create: ["create.md", "references/phases.md", "references/send.md"],
  review: ["review.md", "references/specialists.md"],
};

export function withWorkflow(said: string, skill: string, mode: string): string {
  if (!SUB_COMMANDS.has(mode)) return said;
  const pointer = `Workflow: ${mode}. Follow ${join(skill, guideFile(mode))}.`;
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
Work from the blocks and resolve a link from the file its block names. If a notice says that this answer was cut or saved to a file, or a block is incomplete, read these files whole before you register or delegate. A cut in the middle leaves every tag in place.`;
}

function wholeGuide(file: string): string {
  const text = readTextIfExists(file)?.trim();
  if (!text) throw Error(`Stop before registering or delegating. The procedure is incomplete: ${file} is missing or empty. Start a fresh session with the complete plugin.`);
  return `<procedure file="${file}">\n${text}\n</procedure>`;
}
