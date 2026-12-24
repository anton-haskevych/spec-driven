import { outlineMarkdown } from "../core/markdown";
import type { Lesson } from "../lessons/project-ledger";
import { lessonsForFiles, pointToLesson } from "../lessons/recall";
import { splitAtBudget } from "./text";

const PROJECT_LESSONS_LIMIT = 3000;
const PATH_LIKE = /^[\w@.{}-]+(\/[\w@.{}*-]+)+$/;

// `recall`: how this reader gets a lesson in full. `more`: how it finds those that didn't fit.
export function projectLessonsBlock(lessons: readonly Lesson[], phaseEntry: string | undefined, recall: string, more = recall): string {
  const paths = outlineMarkdown(phaseEntry ?? "").codeSpans.map((span) => span.code).filter((code) => PATH_LIKE.test(code));
  const matching = lessonsForFiles(lessons, paths);
  const { shown } = splitAtBudget(matching.map(pointToLesson), PROJECT_LESSONS_LIMIT, String);
  const hiddenNote = shown.length < matching.length ? `\n${matching.length - shown.length} more lessons match; ${more}.` : "";
  const coverage = phaseEntry === undefined || shown.length < matching.length ? "Partial" : "Complete";
  const heading = `### Project lessons for this phase's files (${matching.length} match, most-seen first)`;
  return `${heading}\n${coverage} pointer list. Linked lessons in docs/specs/_ledger/<file> — ${recall}.\n${shown.join("\n")}${hiddenNote}`;
}
