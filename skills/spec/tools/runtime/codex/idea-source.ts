import { graphCommand } from "../../commands/graph";
import { portfolioTable } from "../../commands/list";
import { isoDay } from "../../core/schedule";
import type { Git } from "../../core/git";
import type { parseIdeaInvocation } from "./invocation";
import { archiveIdea, ideaEdit } from "./planning-entry-local";
import type { PlanningScope } from "./planning-evidence";

type IdeaInput = NonNullable<ReturnType<typeof parseIdeaInvocation>>;

export function savedIdea(scope: PlanningScope, git: Git, head: string) {
  const move = archiveIdea(scope, { action: "promote" });
  if (!move) return;
  const { path, before } = move.remove;
  const blob = git.run(["cat-file", "blob", head + ":" + path]);
  if (blob.code || blob.stderr || blob.stdout !== before) return;
  return { path, detail: before };
}

export function proposal(scope: PlanningScope, input: IdeaInput) {
  if ("reason" in input) {
    const move = archiveIdea(scope, input);
    if (!move) return;
    const { remove, archive } = move;
    const edits = [remove, archive];
    return { edits, path: archive.path, binding: [input.action, edits],
      question: (input.action === "drop" ? "Drop " : "Close ") + remove.path + " and archive it at " + archive.path + "?",
      detail: "Resolution: " + move.resolution };
  }
  if (input.action !== "append") return;
  const { quote, title } = input;
  const edit = ideaEdit(scope, quote, title);
  if (!edit) return;
  return { edits: [edit], path: edit.path, binding: edit,
    question: "Append to the open idea at " + edit.path + "?",
    detail: quote };
}

export function overlap(scope: PlanningScope, controller?: { keywords: string; paths: string[] }) {
  if (!controller) return "";
  const { keywords, paths } = controller;
  if (!keywords.trim() || !paths.length || paths.some(path => !path.trim())) return;
  return "Open work matching " + keywords + "\n" + portfolioTable(scope.cwd, [keywords], isoDay(new Date()))
    + "\nFile overlap for " + paths.join(", ") + "\n" + graphCommand(scope.cwd, ["files", ...paths]);
}
