import type { Result } from "../core/result";

export const OLD_PLUGIN = "This session runs an older plugin. Restart it, then load /spec again: until then a resumed chat goes on with the old plugin.";
export const REPLACED = "The hub was replaced. Run this again.";

// Thrown inside the hub, so an open transaction is undone. Callers get its text as a reason.
export class Refusal extends Error {}

function codeOf(error: unknown): string {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "";
}

const DAMAGE = /^SQLITE_(CORRUPT|NOTADB)/;
const NO_ACCESS = /^(SQLITE_(READONLY|CANTOPEN|PERM|AUTH)|EACCES|EPERM|EROFS)/;
const NO_SPACE = /^(SQLITE_FULL|ENOSPC|EDQUOT)/;
const BUSY = /^SQLITE_(BUSY|LOCKED)/;

export const isDamage = (error: unknown) => DAMAGE.test(codeOf(error));
// One row broke a limit of its table. The rest of the change is still good.
export const isRowRefused = (error: unknown) => codeOf(error).startsWith("SQLITE_CONSTRAINT");
export const isBusy = (error: unknown) => BUSY.test(codeOf(error));

// What a person can act on. Anything else is a bug and is thrown on.
export function refused(error: unknown, folder: string): Result<never> {
  if (error instanceof Refusal) return { ok: false, reason: error.message };
  const code = codeOf(error);
  if (NO_ACCESS.test(code)) return { ok: false, reason: `Can't write to ${folder}. In Codex, allow that folder in its permissions, then try again.` };
  if (NO_SPACE.test(code)) return { ok: false, reason: "The disk is full. Nothing was saved. Free some space, then try again." };
  if (isBusy(error)) return { ok: false, reason: "The hub is busy. Nothing was saved. Try again in a moment." };
  if (code.startsWith("SQLITE_IOERR")) return { ok: false, reason: `The disk under ${folder} reports an error (${code}). Nothing was saved.` };
  throw error;
}

const FIRST_SAFE = [[3, 44, 6], [3, 50, 7], [3, 51, 3]] as const;

// Older versions can damage a WAL file (https://www.sqlite.org/wal.html). The fix went into two older lines as well.
export function sqliteProblem(version: string, platform: string): string | undefined {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  const newest = FIRST_SAFE.at(-1)!;
  const safe = major > newest[0] || (major === newest[0] && minor > newest[1])
    || FIRST_SAFE.some((line) => major === line[0] && minor === line[1] && patch >= line[2]);
  if (safe) return undefined;
  const update = platform === "darwin" ? "Update macOS, it brings SQLite with it." : "Install Bun 1.5.0 or later.";
  return `SQLite ${version} can damage the hub. ${update}`;
}
