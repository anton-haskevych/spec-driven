import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { systemRunner } from "../../core/run";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { writeAtomically } from "../../core/session-state";
import { identity, writerInstance } from "../../core/writer-instance";
import { socketInstance } from "./writer-instance";
import type { CandidateAssets } from "../package/candidate";

// This CLI computes the control path from home. Keep custom selectors and unverified layouts on fresh discovery.
const supportedCli = "0.179.0";

export interface Selection {
  socketPath: string;
  key: string;
  recognized(): boolean;
  file: string;
  current(): boolean;
}

export function cliInstance(expected?: string) {
  try {
    const path = Bun.which("codex");
    if (!path) return;
    const binary = realpathSync.native(path);
    if (expected && (path !== "/opt/homebrew/bin/codex" || binary !== expected)) return;
    return JSON.stringify([path, ...identity(lstatSync(path, { bigint: true })), binary, ...writerInstance(binary)]);
  } catch { return; }
}

export function publicationSelection(assets: CandidateAssets) {
  if (process.platform !== "darwin" || process.env.CODEX_HOME) return;
  const home = join(homedir(), ".codex");
  const binary = join("/opt/homebrew/Caskroom/codex", supportedCli, "bin/codex");
  return selection(assets, home, () => cliInstance(binary), () => {
    const info = systemRunner.run(["/usr/bin/codesign", "--display", "--verbose=2", binary], { timeoutMs: 500 });
    return info.code === 0 && /^Identifier=codex$/m.test(info.stderr) && /^TeamIdentifier=2DC432GLL2$/m.test(info.stderr);
  });
}

export function selection(assets: CandidateAssets, home: string, executable: () => string | undefined, recognized: () => boolean): Selection | undefined {
  const socketPath = join(home, "app-server-control/app-server-control.sock");
  function keyForInstallation() {
    try {
      const cli = executable();
      if (!cli || realpathSync.native(home) !== home) return;
      return Bun.SHA256.hash(JSON.stringify([assets.root, assets.revision, home, cli, socketInstance(socketPath)]), "hex");
    } catch { return; }
  }
  const key = keyForInstallation();
  if (!key) return;
  return { key, recognized, socketPath, file: join(home, "spec-driven-selection.json"), current: () => keyForInstallation() === key };
}

export function readSelection(source: Selection) {
  try {
    const file = lstatSync(source.file);
    if (!file.isFile() || file.size > 1024 || (file.mode & 0o022) !== 0 || file.uid !== process.getuid?.()) return;
    const value = parseJson(readFileSync(source.file, "utf8"));
    if (!isRecord(value) || value.key !== source.key || value.cliVersion !== supportedCli ||
      !reportedVersion(value.appServerVersion) || !source.current()) return;
    return { socketPath: source.socketPath, cliVersion: value.cliVersion, appServerVersion: value.appServerVersion };
  } catch { return; }
}

export function rememberSelection(source: Selection, daemon: { socketPath: string; cliVersion: string; appServerVersion: string }) {
  if (daemon.cliVersion !== supportedCli || daemon.socketPath !== source.socketPath || !source.recognized() || !source.current()) return;
  try {
    writeAtomically(source.file, JSON.stringify({ key: source.key, cliVersion: daemon.cliVersion, appServerVersion: daemon.appServerVersion }));
  } catch { /* Discovery remains available on a read-only home. */ }
}

export function reportedVersion(value: unknown): value is string {
  return typeof value === "string" && Bun.semver.satisfies(value, ">=0.0.0");
}
