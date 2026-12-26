import { readFileSync } from "node:fs";
import { join } from "node:path";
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

export function workflowGuide(skill: string, mode: string): string {
  if (!SUB_COMMANDS.has(mode)) return "";
  const file = join(skill, guideFile(mode));
  const pointer = `Workflow: ${mode}. Follow ${file}.`;
  try {
    return [pointer, openingOf(readFileSync(file, "utf8"))].filter(Boolean).join("\n\n");
  } catch {
    return pointer;
  }
}
