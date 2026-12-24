import { parseJson } from "../core/json";
import type { LeftOut } from "../sessions/saved-copy";
import { isPictureOrFont, isPlainText, isPrivateKey, secretIn, secretName } from "../sessions/secret-rules";
import { guessedIn } from "../sessions/unsaved-secrets";

// Reads what `git diff` and `git log` print with these, whatever the person's own settings are.
export const ADDED_LINES = ["--raw", "-p", "-U0", "--text", "--no-abbrev", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short"] as const;

export interface Reading {
  // The content of a file by its id. Undefined: it can't be read.
  blob(id: string): string | undefined;
  // Then somebody decided about what is in it, so pictures pass and nothing is guessed. Whoever makes a screenshot of a key
  // and doesn't commit it, didn't.
  isCommitted: boolean;
  // Then the project's hooks run with the push, and they bring what Git LFS keeps.
  runsHooks?: boolean;
}

interface Changed { path: string; blob: string; isNew: boolean; added: string[] }

const CHANGED = /^:+[0-7 ]+ (?:[0-9a-f]+ )+([A-Z])\d*\t(.+)$/;
const GONE = "D", NEW = "A";

// Files that hold a key by their name or by what was added, and those where nobody can tell.
export function secretsAdded(patch: string, reading: Reading): LeftOut[] {
  return changedFiles(patch).flatMap((file) => {
    const found = secretOf(file, reading);
    return found ? [{ path: file.path, ...found }] : [];
  });
}

function secretOf({ path, blob, isNew, added }: Changed, reading: Reading): Omit<LeftOut, "path"> | undefined {
  const inName = secretIn(path);
  if (inName) return keyOf(inName);
  if (secretName(path, reading.isCommitted)) return { why: "looks like a secret by its name" };
  const text = added.join("\n"), whole = () => reading.blob(blob), kind = secretIn(text) ?? (!isNew && isPrivateKey(text, whole) ? "a private key" : undefined);
  if (kind) return keyOf(kind);
  if (!reading.runsHooks && LFS_CHANGED.test(text) && whole()?.startsWith(LFS_FILE)) return { why: KEPT_BY_LFS };
  const guessed = reading.isCommitted ? undefined : guessedIn(path, text, () => whole() ?? text);
  if (guessed) return keyOf(guessed);
  return isPlainText(text) || (reading.isCommitted && isPictureOrFont(whole() ?? "")) ? undefined : { why: "isn't plain text, so nobody can tell whether it holds a key" };
}

// Git has only a note about such a file, and the file goes to another server.
export const KEPT_BY_LFS = "is kept by Git LFS";
const LFS_FILE = "version https://git-lfs.github.com/spec/", LFS_CHANGED = /^oid sha256:[0-9a-f]{64}$/m;

export const keyOf = (kind: string): Omit<LeftOut, "path"> => ({ why: "may hold a key", kind });

function changedFiles(patch: string): Changed[] {
  const files = new Map<string, Changed>();
  // The lines of a file start at its first `@@`. Until then `+++` names it, after that it is a line like any other.
  let lines: string[] | undefined, isHeader = false;
  for (const line of patch.split("\n")) {
    const [, status, name] = CHANGED.exec(line) ?? [];
    if (status && name && status !== GONE) {
      const path = pathOf(name);
      files.set(path, { path, blob: line.slice(0, line.indexOf("\t")).split(" ").at(-2) ?? "", isNew: status === NEW, added: [] });
    } else if (line.startsWith("diff --git ")) [lines, isHeader] = [undefined, true];
    else if (line.startsWith("@@ ")) isHeader = false;
    else if (isHeader && line.startsWith("+++ ")) lines = files.get(pathOf(line.slice(4).replace(/\t$/, "")).slice(2))?.added;
    else if (!isHeader && line.startsWith("+")) lines?.push(line.slice(1));
  }
  return [...files.values()];
}

// Git quotes a name with a quote, a backslash or a control character in it.
function pathOf(name: string): string {
  if (!name.startsWith('"')) return name;
  const read = parseJson(name.replace(/\\([0-7]{3})/g, (_, octal: string) => `\\u${Number.parseInt(octal, 8).toString(16).padStart(4, "0")}`).replace(/\\a/g, "\\u0007").replace(/\\v/g, "\\u000b"));
  return typeof read === "string" ? read : name;
}
