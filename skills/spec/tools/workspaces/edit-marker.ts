import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { parseJson } from "../core/json";
import { probeProcess } from "../core/pid-file";

export function editDetails(scope: string, repository: string) {
  if (!scope.startsWith("edit:")) return;
  const tuple = parseJson(scope.slice(5));
  if (!Array.isArray(tuple) || tuple.length !== 5 || JSON.stringify(tuple) !== scope.slice(5)) return;
  const [common, root, spec, phase, allowed] = tuple;
  if (common !== repository || typeof root !== "string" || realpathSync.native(root) !== root
    || typeof spec !== "string" || !spec || typeof phase !== "string" || !phase
    || !Array.isArray(allowed) || !allowed.every(entry => typeof entry === "string")) return;
  return { root, spec, allowed };
}

export class EditInProgress {
  readonly ok = false;
  readonly reason = "Waiting for a board edit";
  constructor(readonly name: string, readonly fingerprint: string) {}
}

export function activeEdit(dir: string, name: string, observed?: string) {
  const match = /^workspace\.legacy-([1-9]\d*)-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(name);
  if (!match || probeProcess(Number(match[1])) === "gone") return;
  const file = join(dir, name);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1) return;
  const token = observed ?? readIfPresent(file);
  if (!token?.startsWith(match[2] + "|") || !editDetails(token.slice(37), dirname(dir))) return;
  return new EditInProgress(name, Bun.CryptoHasher.hash("sha256", token, "hex"));
}
