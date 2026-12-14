import { join } from "node:path";
import { readTextIfExists } from "./files";
import { outlineMarkdown } from "./markdown";

const PLUGIN_TAXONOMY = join(import.meta.dir, "..", "..", "taxonomy.md");
const PROJECT_TAXONOMY = join(".claude", "taxonomy.md");
const VALUE_TOKEN = /^[a-z][a-z-]*$/;

export function allowedStatuses(projectDir: string): string[] {
  return allowedFieldValues(projectDir, "status");
}

export function allowedFieldValues(projectDir: string, field: string): string[] {
  const project = projectFieldValues(projectDir, field);
  if (project.length || (field !== "status" && field !== "scope")) return project;
  return fieldValues(readTextIfExists(PLUGIN_TAXONOMY) ?? "", field);
}

export function statusValues(markdown: string): string[] {
  return fieldValues(markdown, "status");
}

export function fieldValues(markdown: string, field: string): string[] {
  const section = new RegExp(`^${field}\\b`, "i");
  const values = outlineMarkdown(markdown)
    .codeSpans.filter((span) => section.test(span.section) && VALUE_TOKEN.test(span.code))
    .map((span) => span.code);
  return [...new Set(values)];
}

export function projectFieldValues(projectDir: string, field: string): string[] {
  return fieldValues(readTextIfExists(join(projectDir, PROJECT_TAXONOMY)) ?? "", field);
}
