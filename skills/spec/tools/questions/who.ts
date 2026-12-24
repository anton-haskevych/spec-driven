import { basename } from "node:path";
import type { Env } from "../core/env";
import { authorName, runnerName, type Git } from "../core/git";
import { ownSessionId } from "../sessions/own";

// The session that asks, else the tree it asks from.
export function askerOf(env: Env, projectDir: string): string {
  return ownSessionId(env) ?? `tree ${basename(projectDir)}`;
}

// The person whose words the answer quotes: the configured git name, else git's author name. Or their overseer.
export function answererOf(git: Git, asOverseer = false): string {
  const configured = runnerName(git), person = configured.ok ? configured.value : (authorName(git) ?? "unknown");
  return asOverseer ? OVERSEER + person : person;
}

// An overseer decides routine questions of its crew by itself. That is kept in the name, so everybody who reads the answer,
// older plugins too, sees that no person gave it.
const OVERSEER = "the overseer of ";
export const isOverseers = (by: string): boolean => by.startsWith(OVERSEER);

// For where an answer is kept or shown without its name.
export const overseersWords = (answer: string): string => `${answer} (decided by the overseer, approves nothing)`;
