import { existsSync } from "node:fs";
import { join } from "node:path";

// Tools that run from a source checkout may be unfinished. So they have a hub of their own (hub/files.ts) and keep off real
// projects (off-limits.ts).

export const PACKAGE = join(import.meta.dir, "../../../..");

// Both apps unpack a plugin into such a folder. Codex's copy has a .git folder too.
const INSTALLED = /\/cache\/[^/]+\/spec-driven\/[^/]+$/;

export const runsFromSource = (folder = PACKAGE) => existsSync(join(folder, ".git")) && !INSTALLED.test(folder);
