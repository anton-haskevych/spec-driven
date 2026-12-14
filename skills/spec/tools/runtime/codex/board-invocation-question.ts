import type { BoardBinding } from "./board-invocation";
import { COMPLETED_JOIN_END } from "./board-end";
import type { NativeBoardRequest as BoardRequest } from "./phase-structure";
import type { PlanScope } from "./paired-plan";

function describe(request: BoardRequest, scope: PlanScope): string {
  const quoted = (text: string) => JSON.stringify(text);
  const { operation, structure, transition: { selected } } = scope;
  if (request.action === "phase") {
    if (!structure || operation.action !== "plan") throw Error("Missing phase evidence");
    const { id, title, file, defaultBranch, main, refs, previous, parts } = structure;
    if (operation.command === "task" || operation.command === "move") {
      if (!structure.tasks?.length) throw Error("Missing task changes");
      return [
        (operation.command === "task" ? "Add" : "Move") + " these tasks to phase " + id + " " + quoted(title) + " in one plan change.",
        ...structure.tasks.map(task => quoted(task.id) + " " + quoted(task.text)
          + (task.from ? " from phase " + task.from.id + " " + quoted(task.from.title) + " in " + quoted(task.from.file) : "")),
        "Use " + quoted(file) + " published on origin/" + defaultBranch + " at " + main + ". Leave files unchanged.",
        "Publish the board changes below and end only this registration.",
      ].join("\n\n");
    }
    if (operation.command === "split" && !parts?.length) throw Error("Missing split phases");
    const change = operation.command === "split"
      ? "Split phase " + id + " " + quoted(title) + " and preserve task IDs.\n"
        + parts!.map(part => "Phase " + part.id + " " + quoted(part.title) + " uses " + quoted(part.file)
          + " with tasks " + JSON.stringify(part.tasks) + ".").join("\n")
      : operation.command === "add"
      ? "Add phase " + id + " " + quoted(title) + (operation.intent.after ? " after phase " + operation.intent.after : " at the end")
        + " with " + JSON.stringify(operation.intent.edges) + " and tasks " + JSON.stringify(operation.intent.tasks) + "."
      : "Set phase " + id + " " + quoted(previous!.title) + ". Current fields " + JSON.stringify(previous)
        + ". Apply only " + JSON.stringify(operation.intent.fields) + ".";
    return [
      change,
      "Resulting phase order " + structure.order.join(" → ") + ".",
      ...(refs.length ? ["Referenced phases " + JSON.stringify(refs) + "."] : []),
      ...(operation.command === "set" && operation.intent.fields.gate
        ? ["This adds a gate requirement only. Approval of the gate itself is a separate decision."] : []),
      "Use " + (parts ? "the listed files" : quoted(file)) + " published on origin/" + defaultBranch + " at " + main + ". Leave files unchanged.",
      "Publish the board changes below and end only this registration.",
    ].join("\n\n");
  }
  if ("from" in request && request.from !== undefined) {
    if (!selected) throw Error("Missing phase-scoped task");
    const task = "task " + quoted(selected.task) + " " + quoted(selected.text)
      + " in phase " + quoted(selected.phase) + " " + quoted(selected.title);
    if (request.action === "edit") return "Change " + task + " to " + quoted(request.text) + ".";
    if (request.action === "move") return "Move " + task + " to phase " + quoted(request.to) + ".";
    return "Remove " + task + ".";
  }
  switch (request.action) {
    case "join": return "The board will become the source of truth for this spec.";
    case "edit": return "Change " + quoted(request.task) + " to " + quoted(request.text) + ".";
    case "drop": return "Remove the task " + quoted(request.task) + ".";
    case "move": return "Move " + quoted(request.task) + " to " + quoted(request.to) + ".";
    case "add": return "Add " + quoted(request.text) + " to " + quoted(request.phase) + ".";
    case "rename": return "Rename " + quoted(request.phase) + " to " + quoted(request.title) + ".";
    case "add-dependency": return "Make " + quoted(request.phase) + " depend on " + quoted(request.prerequisite) + ". Keep all other dependencies.";
    case "remove-dependency": return "Remove " + quoted(request.prerequisite) + " as a prerequisite of " + quoted(request.phase)
      + ". Keep all other dependencies.";
  }
}

export function boardQuestion(scope: PlanScope, request: BoardRequest) {
  const { operation, holder, transition: { from, to, changes } } = scope;
  const answer = operation.action === "join" ? "Yes, join this spec" : "Yes, update this plan";
  const action = operation.action === "join"
    ? "Join " + request.spec + " from origin/" + operation.defaultBranch + " at " + operation.main + " and publish its board banner"
    : "Update " + request.spec + " from plan v" + from + " to v" + to;
  const question = [
    action + " as " + holder.user + " in " + scope.cwd + "?",
    describe(request, scope),
    "Board " + (operation.expectedTip ?? "new"),
    ...changes.map(file => file.path + "\n\n    " + (file.text?.trimEnd() ?? "delete").split("\n").join("\n    ")),
    'Reply exactly "' + answer + '" to publish these changes.',
  ].join("\n\n");
  return { answer, question };
}

export function proposal(bound: BoardBinding, scope: PlanScope, request: BoardRequest, proposedAt: string) {
  if (scope.selectionId !== bound.active.selectionId || !scope.transition.changes.length) return;
  const fingerprint = Bun.CryptoHasher.hash("sha256", JSON.stringify([bound.pin, request, proposedAt, { ...scope, selectionId: bound.pin.originalTurn }]), "hex");
  const receipt = JSON.stringify({ request, proposedAt, fingerprint });
  const draft = boardQuestion(scope, request);
  if (!scope.completedJoin) return { receipt, ...draft };
  const { path, defaultBranch, commit } = scope.completedJoin;
  const source = "Use the published banner in " + JSON.stringify(path) + " on origin/" + defaultBranch + " at " + commit
    + ". Local files stay unchanged.";
  return { receipt, answer: draft.answer, question: [COMPLETED_JOIN_END, source, draft.question].join("\n\n") };
}
