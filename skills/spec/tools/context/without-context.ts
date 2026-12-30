import { guideFile, type ContextRequest } from "./request";

// What a skill says when a mode that needs a spec's plan found none. The plain command says nothing then.
export function withoutContext({ mode, name }: ContextRequest, isAssigned: boolean): string {
  if (isAssigned) return `Stop: ${name} has no readable plan here. Claim nothing, change nothing and report this to the overseer.`;
  if (!name) return mode === "babysit" ? "No spec named. Ask which spec and PR group this is about." : "No spec named, and this tree could not be read. Take the spec from the conversation or ask which one.";
  return `No plan was loaded for '${name}'. Follow SKILL.md → Preconditions for \`${mode}\`. Only if it lets you continue, read ${guideFile(mode)} whole and go on there.`;
}
