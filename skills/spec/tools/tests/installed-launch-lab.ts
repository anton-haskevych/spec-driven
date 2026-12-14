import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CandidateAssets } from "../runtime/codex/candidate";
import { installer } from "./installed-file-proof-cases";

export function launchLab(qa: string, home: string, bin: string, assets: CandidateAssets) {
  const pilot = join(qa, "pilot");
  const target = join(qa, "trees/alpha");
  const codex = join(qa, "home");
  const claude = join(qa, "peer-git-home");
  const peer = join(claude, "candidate");
  const socket = join(home, "lab.sock");
  mkdirSync(claude);
  mkdirSync(join(qa, "evidence"));
  renameSync(join(home, "claude-package"), peer);
  const listing = [{ id: "spec-driven@spec-driven-marketplace", enabled: true, version: assets.version, installPath: peer, scope: "user" }];
  writeFileSync(join(bin, "claude"), `#!/bin/sh
[ "$CLAUDE_CONFIG_DIR" = ${Bun.$.escape(claude)} ] && [ "$*" = "plugin list --json" ] || exit 99
printf '%s\\n' ${Bun.$.escape(JSON.stringify(listing))}
`);
  writeFileSync(join(home, "wrong-version"), "configured catalog disabled");
  const ps = Bun.which("ps");
  if (!ps) throw Error("missing process observation");
  writeFileSync(join(bin, "ps"), `#!/bin/sh\nexec ${Bun.$.escape(ps)} "$@"\n`);
  const catalog = installer(socket, codex, pilot, assets.root, assets.version, undefined, target);
  return {
    catalog,
    setup: [codex, socket, claude, assets.revision, qa],
    mark: () => writeFileSync(join(qa, ".spec-driven-launch-proof"), "spec-driven private launch proof v1\n", { flag: "wx" }),
  };
}
