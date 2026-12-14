import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import { createTree } from "./tree";

test("packaged named crew and reserved execute stop before discovery without paired writers", () => {
  const tree = createTree("crew-entry-");
  try {
    const cwd = join(tree.root, "project");
    mkdirSync(cwd);
    const assets = inspectCandidate(realpathSync(join(import.meta.dir, "../../../..")));
    if (!assets.ok) throw Error(assets.reason);
    const { root, revision } = assets.value;
    const tools = join(root, "skills/spec/tools");
    for (const [name, request] of [
      ["spec", "oversee-crew alpha"], ["spec-oversee-crew", "alpha"], ["spec", "execute alpha 1"],
    ] as const) {
      const skill = join(root, "skills", name, "SKILL.md");
      const child = Bun.spawnSync([process.execPath, "--preload", join(tools, "tests/writer-readiness-preload.ts"),
        join(tools, "codex.ts"), "--skill", skill, "--request", request, "--revision", revision], {
        cwd, env: { PATH: tree.root, HOME: tree.root, CODEX_THREAD_ID: "controller" },
      });
      expect(child.exitCode).toBe(1);
      expect(child.stderr.toString()).toBe('writer-readiness {"sync":[],"async":[],"spawns":0}\n');
      expect(child.stdout.toString()).toContain("Crew held. Paired Codex and Claude writer participation is unverified");
      expect(readdirSync(cwd)).toEqual([]);
    }
  } finally { tree.cleanup(); }
}, 30_000);
