import { join } from "node:path";
import { SPEC_NAME } from "../launch/title";
import { wholeGuide, type CrewWorkflow } from "./overview";

// What the live briefing says about whoever asked for it.
//   start     nobody runs the crew, because it is new or finished
//   continue  this session runs it
//   succeed   this session may take it over: a rotation started it for that, or the overseer is gone
//   ask       somebody else runs it, or nobody can tell, so only the user's word moves it
export type CrewRole = "start" | "continue" | "succeed" | "ask";

export interface CrewJob {
  role: CrewRole;
  // It runs one spec and not the whole board.
  named: boolean;
  // It has work there, or sends some by itself.
  cloud: boolean;
}

const COMMON = "oversee-crew.md", TAKING_OVER = "references/crew/succession.md", CLOUD = "references/crew/cloud.md";

const ROLE: Record<CrewRole, string> = {
  start: "Role: nobody runs this crew. Follow its start first. The other files count once `crew start` says that it is yours.",
  continue: "Role: you run this crew. Go on at §3 of the common guide.",
  succeed: "Role: you may take this crew over. Follow the takeover first. The other files count once `crew start` gave you the crew. When it refuses, stop.",
  ask: "Role: this crew is not yours. Start and change nothing unless the user asked for the takeover.",
};

function filesFor({ role, named }: CrewJob): { now: string[]; afterTakeover: string[] } {
  const operating = [COMMON, ...named ? ["references/crew/one-spec.md"] : []];
  switch (role) {
    case "start": return { now: [named ? "references/crew/one-spec-start.md" : "references/crew/start.md", ...operating], afterTakeover: [] };
    case "continue": return { now: operating, afterTakeover: [] };
    case "succeed": return { now: [TAKING_OVER, ...operating], afterTakeover: [] };
    case "ask": return { now: [TAKING_OVER], afterTakeover: operating };
  }
}

const HOW = `The procedure stands in one \`<procedure>\` block for each file, and the briefing follows it. Resolve a link from the file its block names. Don't open a delivered file again. If a notice says that this answer was cut, read the files whole before you act. Never run the briefing again for that.`;

// Stands before the briefing, which is always whole. In a small room the last files are only named.
export function deliverCrew(skill: string, { crew, pack }: CrewWorkflow, { room = Infinity, host }: { room?: number; host?: string } = {}): string {
  const { now, afterTakeover } = filesFor(crew), files = now.map(file => join(skill, file)), blocks = files.map(wholeGuide);
  const list = (paths: readonly string[]) => paths.map(path => `- ${path}`).join("\n");
  const front = (count: number) => [
    ROLE[crew.role], HOW,
    count < files.length ? `These files did not fit. Read them whole before you act:\n${list(files.slice(count))}` : undefined,
    afterTakeover.length ? `When \`crew start\` says that the crew is yours, and only then read these files whole:\n${list(afterTakeover.map(file => join(skill, file)))}` : undefined,
    crew.cloud ? `This crew works in the cloud too. Read ${join(skill, CLOUD)} before you act on that work.` : undefined,
    host, ...blocks.slice(0, count),
  ].filter(Boolean).join("\n\n");
  let count = files.length;
  while (count > 0 && front(count).length + pack.length > room) count--;
  return front(count);
}

// The flag that tells a skill's briefing from the plain command. It never leaves Claude's entry.
export const WITH_GUIDE = "--guide";

// What loading the skill in Claude leads to. Only the live briefing knows the role.
export function briefingStep(skill: string, args: readonly string[]): string {
  const [spec] = args;
  const scope = args.length === 0 ? "" : args.length === 1 && spec && SPEC_NAME.test(spec) ? ` --spec ${spec}` : " [--spec <spec>]";
  return `Workflow: oversee-crew. Read the live crew briefing first. Run this once, in the foreground and in the project's main checkout:

bun "${join(skill, "tools/spec.ts")}" crew overseer ${WITH_GUIDE}${scope}

Its answer holds the briefing and the procedure for your role. Follow that. An answer without a procedure is a stop: say what it says and change nothing. Until then start nothing and open no other guide.`;
}
