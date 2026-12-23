import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";

interface Origin {
  destination: string;
  key: string;
}

const uncertain = { ok: false, reason: "cannot verify claim origin destination" } as const;

function pinned(destination: string, identity = destination): Result<Origin> {
  return { ok: true, value: { destination, key: createHash("sha256").update(identity).digest("hex") } };
}

function localOrigin(git: Git, url: string): Result<Origin> {
  const file = url.startsWith("file:///");
  let path = file ? fileURLToPath(url) : url;
  if (file && pathToFileURL(path).href !== url) return uncertain;
  if (!isAbsolute(path)) {
    if (/^[~-]/.test(path)) return uncertain;
    const root = git.run(["rev-parse", "--show-toplevel"]);
    const cwd = root.stdout.replace(/\n$/, "");
    if (root.code !== 0 || !isAbsolute(cwd) || /[\r\n\0]/.test(cwd)) return uncertain;
    // join() would collapse ".." before resolving intermediate symlinks.
    path = cwd + "/" + path;
  }
  const physical = realpathSync.native(path);
  const dir = lstatSync(physical, { bigint: true });
  if (!dir.isDirectory() || !lstatSync(join(physical, "HEAD")).isFile()
    || !["refs", "objects"].every((name) => lstatSync(join(physical, name)).isDirectory())
    || [".git", "commondir"].some((name) => lstatSync(join(physical, name), { throwIfNoEntry: false }))) return uncertain;
  const destination = file ? pathToFileURL(physical).href : physical;
  return pinned(destination, JSON.stringify([destination, String(dir.dev), String(dir.ino)]));
}

const SSH_SHORTHAND = /^(?:[\w.-]+@)?(?:[\w.-]+|\[[\da-f:]+\]):[^:]/i;

function resolveOrigin(git: Git, url: string): Result<Origin> {
  try {
    if (/^(?:https?|git|ssh):\/\//.test(url)) {
      const parsed = new URL(url);
      if (!parsed.hostname || parsed.password || parsed.search || parsed.hash || (parsed.protocol !== "ssh:" && parsed.username)) return uncertain;
      return pinned(url);
    }
    if (url.startsWith("file:///") || !/^[^/]*:/.test(url)) return localOrigin(git, url);
    return !/^file:/i.test(url) && !url.includes("://") && SSH_SHORTHAND.test(url) ? pinned(url) : uncertain;
  } catch {
    return uncertain;
  }
}

export function claimOrigin(git: Git): Result<Origin | undefined> {
  const names = git.run(["remote"]);
  if (names.code !== 0) return uncertain;
  if (!names.stdout) return { ok: true, value: undefined };
  const remotes = names.stdout.trim().split("\n");
  if (!remotes.includes("origin")) return { ok: false, reason: "no origin among configured remotes" };
  const fetch = git.run(["remote", "get-url", "--all", "origin"]);
  const push = git.run(["remote", "get-url", "--push", "--all", "origin"]);
  const url = fetch.stdout.replace(/\n$/, "");
  if (fetch.code !== 0 || push.code !== 0 || !url || url !== url.trim() || /[\r\n\0]/.test(url)
    || remotes.includes(url) || fetch.stdout !== push.stdout) {
    return { ok: false, reason: "one matching origin URL required for reads and writes" };
  }
  const redirects = git.run(["config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"]);
  if (redirects.code !== 1 || redirects.stdout || redirects.stderr) return { ok: false, reason: "cannot verify origin without URL rewrites" };
  const resolved = resolveOrigin(git, url);
  return resolved.ok && remotes.includes(resolved.value.destination) ? uncertain : resolved;
}

export function claimOriginKey(git: Git): Result<string | undefined> {
  const result = claimOrigin(git);
  return result.ok ? { ok: true, value: result.value?.key } : result;
}

export function sameMessage(git: Git, sha: string, record: Readonly<Record<string, unknown>>): boolean {
  const result = git.run(["--no-replace-objects", "cat-file", "commit", sha]);
  const separator = result.stdout.indexOf("\n\n");
  return result.code === 0 && separator > 0 && isDeepStrictEqual(parseJson(result.stdout.slice(separator + 2)), record);
}

