import { secretIn, secretName } from "../sessions/secret-rules";
import { parseJson } from "../core/json";

// Reads what `git diff` and `git log` print with these, whatever the person's own settings are.
export const ADDED_LINES = ["--raw", "-p", "-U0", "--no-abbrev", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short"] as const;

export interface Secret { path: string; why: string }

const NEW_FILE = /^::?0+ [0-7 ]+ [0-9a-f ]+ A\t(.+)$/;

// Files that hold a key, by their name or by a line that was added.
export function secretsAdded(patch: string): Secret[] {
  const found = new Map<string, string>(), added = new Map<string, string[]>();
  let lines: string[] | undefined;
  for (const line of patch.split("\n")) {
    const created = NEW_FILE.exec(line)?.[1];
    if (created && secretName(pathOf(created))) found.set(pathOf(created), "looks like a secret by its name");
    if (line.startsWith("diff --git ")) lines = undefined;
    else if (lines === undefined && line.startsWith("+++ b/") || line.startsWith('+++ "b/')) {
      const path = pathOf(line.slice(4).replace(/\t$/, "")).slice(2);
      added.set(path, lines = added.get(path) ?? []);
    } else if (line.startsWith("+")) lines?.push(line.slice(1));
  }
  for (const [path, text] of added) {
    const kind = found.has(path) ? undefined : secretIn(text.join("\n"));
    if (kind) found.set(path, `holds what looks like ${kind}`);
  }
  return [...found].map(([path, why]) => ({ path, why }));
}

// Git quotes a name with a quote, a backslash or a control character in it.
function pathOf(name: string): string {
  if (!name.startsWith('"')) return name;
  const read = parseJson(name.replace(/\\([0-7]{3})/g, (_, octal: string) => `\\u${Number.parseInt(octal, 8).toString(16).padStart(4, "0")}`).replace(/\\a/g, "\\u0007").replace(/\\v/g, "\\u000b"));
  return typeof read === "string" ? read : name;
}
