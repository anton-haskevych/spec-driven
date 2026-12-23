import { lstatSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionKey } from "../runtime/identity";
import { LOCAL_CODEX } from "../runtime/sessions";

export function hookDir(id: string, dir = tmpdir()): string {
  const key = sessionKey({ source: LOCAL_CODEX, id });
  return join(dir, `spec-driven-codex-${Bun.CryptoHasher.hash("sha256", key, "hex")}`);
}

export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error("unsafe hook state directory");
  }
}

// Also clears what an older plugin version left here for the same session.
export function clearHookState(dir: string): void {
  ensurePrivateDir(dir);
  rmSync(dir, { recursive: true, force: true });
}
