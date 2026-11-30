import { readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const VERSION = /^\d+\.\d+\.\d+$/;

// A long-lived overseer keeps calling the plugin version its session started on, so fixes installed since
// never reach its crew. The installed versions sit side by side in the plugin cache.
export function newerVersion(own: string, installed: readonly string[]): string | undefined {
  const newer = installed.filter((name) => VERSION.test(name) && Bun.semver.order(name, own) > 0);
  return newer.sort((a, b) => Bun.semver.order(b, a))[0];
}

export function staleToolsLine(toolsDir: string, list: (dir: string) => readonly string[] = readdirSync): string | undefined {
  const versionDir = resolve(toolsDir, "..", "..", "..");
  const own = basename(versionDir);
  if (!VERSION.test(own)) return undefined;
  let installed: readonly string[];
  try {
    installed = list(dirname(versionDir));
  } catch {
    return undefined;
  }
  const newest = newerVersion(own, installed);
  if (!newest) return undefined;
  const tool = join(dirname(versionDir), newest, "skills", "spec", "tools", "spec.ts");
  return `Stale tools: this crew calls spec-driven ${own}, ${newest} is installed → call bun ${tool} from now on`;
}
