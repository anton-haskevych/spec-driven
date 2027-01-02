import type { Database } from "bun:sqlite";
import { claimsIn } from "../claims/claim-store";
import { namedSpecs } from "../record/change-kinds";
import { unsentIn } from "../record/unsent";

// Specs somebody works on, or whose changes aren't on the board yet. Nothing is released or finished for them meanwhile.
export const blockedSpecs = (db: Database, project: string): Set<string> =>
  new Set([...claimsIn(db, project).map(({ spec }) => spec), ...unsentIn(db, project).flatMap(namedSpecs)]);
