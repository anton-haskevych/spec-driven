import { guideFile, SUB_COMMANDS } from "../../context/request";

// What the package has to hold for both apps: a skill for each sub-command, and the reviewers.

export const ALIASES = new Map([...SUB_COMMANDS].map((mode) => [`skills/spec-${mode}/SKILL.md`, mode]));

export const GUIDES = new Set([...ALIASES.values()].map(mode => `skills/spec/${guideFile(mode)}`));

export const REVIEWERS = ["principal-engineer", "integration-architect", "adversarial-tester", "code-quality-reviewer", "prior-art-reviewer"] as const;
export const PERSONAS = [...REVIEWERS, "debugger", "deep-research-analyst"] as const;
