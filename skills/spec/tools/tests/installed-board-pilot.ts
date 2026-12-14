import { expect } from "bun:test";
import { mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";
import { installer } from "./installed-file-proof-cases";
import { marker } from "./installed-file-proof-catalogs";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";

type BoardPilot = Parameters<typeof checkHostRestart>[0] & {
  pilot: WorkingCopy; root: string; codex: string; claude: string; version: string;
  args: [string, string, string, string, string]; env: Record<string, string>;
};

export async function withBoardPilot(repo: TestRepo, runner: Runner, test: (setup: BoardPilot) => Promise<void>) {
  const pilot = repo.clone("pilot");
  const root = realpathSync(repo.root);
  const home = join(root, "home");
  const installerHome = join(root, "codex-installer");
  const socket = join(root, "i.sock");
  const claudeHome = join(root, "claude-installer");
  const codex = join(installerHome, "package");
  const claude = join(claudeHome, "package");
  mkdirSync(home);
  mkdirSync(claudeHome);
  writeFileSync(join(root, ".spec-driven-file-proof"), marker);
  copyCandidateFiles(codex);
  const assets = inspectCandidate(codex);
  if (!assets.ok) throw Error(assets.reason);
  const { version, revision } = assets.value;
  const origin = claimOriginKey(gitAt(pilot.dir, runner));
  if (!origin.ok || !origin.value) throw Error("missing local origin");
  const installations = [
    { source: CLAUDE_CODE_SOURCE, candidate: { root: claude, version, revision } },
    { source: LOCAL_CODEX, candidate: { root: codex, version, revision } },
  ];
  pilot.write(".git/spec-board/writer-floor.json", JSON.stringify({
    schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey: origin.value,
  }));
  await checkInstalledRestart(pilot, home, assets.value, async host => {
    const { cwd, bin, replies } = host;
    renameSync(join(home, "claude-package"), claude);
    const listing = [{ id: "spec-driven@spec-driven-marketplace", enabled: true, version, installPath: claude, scope: "user" }];
    writeFileSync(join(bin, "claude"), "#!/bin/sh\n[ \"$CLAUDE_CONFIG_DIR\" = '" + claudeHome
      + "' ] && [ \"$*\" = 'plugin list --json' ] || exit 99\necho '" + JSON.stringify(listing) + "'\n");
    replies["skills/list"] = null;
    const env = {
      HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
      GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
    };
    const args: BoardPilot["args"] = [installerHome, socket, claudeHome, revision, root];
    const catalog = installer(socket, installerHome, cwd, codex, version);
    try {
      await test({ ...host, pilot, root, codex, claude, version, env, args });
      expect([...catalog.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
    } finally { catalog.stop(); }
  });
}
