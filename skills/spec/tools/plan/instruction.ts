export type BoardRequest = { spec: string } & (
  | { action: "join" }
  | { action: "edit"; task: string; text: string; from?: string }
  | { action: "drop"; task: string; from?: string }
  | { action: "move"; task: string; to: string; from?: string }
  | { action: "add"; phase: string; text: string }
  | { action: "rename"; phase: string; title: string }
  | { action: "add-dependency"; phase: string; prerequisite: string }
  | { action: "remove-dependency"; phase: string; prerequisite: string }
);

type PlanInstruction = BoardRequest | { action: "phase"; spec: string; args: string[] };

export function instructionText(args: readonly string[]) {
  return args.map(value => /[\s"\\']/u.test(value) ? JSON.stringify(value) : value).join(" ");
}

export function planInstruction(request: PlanInstruction, alias = false) {
  const { action, spec } = request;
  if (action === "join") return alias ? undefined : "join " + spec;
  if (action === "phase") return alias ? undefined : instructionText(request.args);
  const prefix = [...(alias ? [] : ["update"]), spec, action];
  const from = "from" in request && request.from ? ["--from", request.from] : [];
  switch (action) {
    case "edit": return instructionText([...prefix, request.task, request.text, ...from]);
    case "move": return instructionText([...prefix, request.task, request.to, ...from]);
    case "drop": return instructionText([...prefix, request.task, ...from]);
    case "rename": return instructionText([...prefix, request.phase, request.title]);
    case "add": return instructionText([...prefix, request.phase, request.text]);
    case "add-dependency":
    case "remove-dependency": return instructionText([...prefix, request.phase, request.prerequisite]);
  }
}

export function needsPlanDecision(request: PlanInstruction) {
  return request.action === "drop" || request.action === "remove-dependency";
}
