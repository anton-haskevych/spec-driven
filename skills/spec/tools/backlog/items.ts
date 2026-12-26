import { join } from "node:path";
import { markdownFilesIn, readTextIfExists } from "../core/files";
import { parseFrontmatter, stringField, stringList } from "../core/frontmatter";
import { readSchedule, type Priority } from "../core/schedule";
import type { CommittedDocs } from "../core/spec-docs";

export const BACKLOG_DIR = join("docs", "specs", "_backlog");
export const CLOSED_DIR = "_closed";

// A backlog file, or with the board on an open card (`card` is its id, `file` empty).
export interface BacklogItem {
  file: string;
  card?: string;
  slug: string;
  title: string;
  body: string;
  tags: string[];
  priority?: Priority;
  due?: string;
  created?: string;
  resolution?: string;
}

export function loadBacklog(projectDir: string): BacklogItem[] {
  const dir = join(projectDir, BACKLOG_DIR);
  return markdownFilesIn(dir).flatMap((name) => {
    const file = join(dir, name);
    const item = parseBacklogItem(file, name.replace(/\.md$/, ""), readTextIfExists(file) ?? "");
    return item ? [item] : [];
  });
}

export function committedBacklog(docs: CommittedDocs): BacklogItem[] {
  return docs.filesIn(BACKLOG_DIR).flatMap((name) => parseBacklogItem(join(BACKLOG_DIR, name), name.replace(/\.md$/, ""), docs.read(join(BACKLOG_DIR, name)) ?? "") ?? []);
}

// A final CR in the author's words can sit immediately before the file's LF.
export function backlogNewline(text: string): string {
  return /^[^\n]*\r\n/.test(text) ? "\r\n" : "\n";
}

export function backlogFrontmatter(text: string) {
  const parsed = parseFrontmatter(text);
  if (parsed.kind !== "invalid") return parsed;
  const lines = text.split("\n");
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  const index = lines.findIndex((line, i) => i < end && /^title:[ \t]+[^ \t"'].*:[ \t]/.test(line));
  if (index < 0) return parsed;
  lines[index] = "title: " + JSON.stringify(lines[index]!.slice("title:".length).trim());
  return parseFrontmatter(lines.join("\n"));
}

export function parseBacklogItem(file: string, slug: string, text: string): BacklogItem | undefined {
  const parsed = backlogFrontmatter(text);
  if (parsed.kind !== "ok") return undefined;
  const title = stringField(parsed.data, "title");
  if (!title) return undefined;
  const { priority, due } = readSchedule(parsed.data);
  const newline = backlogNewline(text);
  const body = parsed.body.endsWith(newline) ? parsed.body.slice(0, -newline.length) : parsed.body;
  return {
    file,
    slug,
    title,
    body: body.trim() ? body : "",
    tags: stringList(parsed.data, "tags"),
    priority,
    due,
    created: stringField(parsed.data, "created"),
    resolution: stringField(parsed.data, "resolution"),
  };
}
