import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

function selectedAppleGit(): string | null {
  if (process.platform !== "darwin" || Bun.which("git") !== "/usr/bin/git" || !Bun.which("/usr/bin/xcrun")) return null;
  const result = Bun.spawnSync(["/usr/bin/xcrun", "--find", "git"], {
    env: { PATH: process.env.PATH }, timeout: 5_000,
  });
  const path = result.stdout.toString().trim();
  return result.exitCode === 0 && isAbsolute(path) && path.endsWith("/git") ? Bun.which(path) : null;
}

export function installedPath(bin: string, git = selectedAppleGit()) {
  if (!git) return bin + ":" + process.env.PATH;
  // Fault injection writes bin/git mid-test. Keep the real executable in
  // its own directory behind bin so a shim can never overwrite its target.
  const tools = mkdtempSync(join(bin, "tools-"));
  symlinkSync(git, join(tools, "git"));
  return [bin, tools, process.env.PATH].join(":");
}

export function installedCommand(bin: string, name: "claude" | "codex", result: unknown) {
  const args = name === "claude" ? ["plugin", "list", "--json"] : ["app-server", "daemon", "version"];
  const checks = args.map((arg, index) => `[ "$${index + 1}" = "${arg}" ]`);
  writeFileSync(join(bin, name), `#!/bin/sh
[ "$#" = "${args.length}" ] && ${checks.join(" && ")} || exit 99
printf '%s\\n' ${Bun.$.escape(JSON.stringify(result))}
`, { mode: 0o755 });
}
