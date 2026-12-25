import { existsSync } from "node:fs";
import { hubFile, hubFolder } from "../hub/files";
import { openHub, type Hub } from "../hub/open";

// A host throws away what a hook printed when it ran out of time.
const BUSY_MS = 500;

// Undefined: nobody here ever used a spec, and then nothing is created. The caller closes it.
export function hubForHook(): Hub | undefined {
  const folder = hubFolder();
  const opened = existsSync(hubFile(folder, 1)) ? openHub(folder) : undefined;
  if (!opened?.ok) return undefined;
  opened.value.db.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
  return opened.value;
}
