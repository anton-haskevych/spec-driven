import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { handoffFixture } from "./claude-handoff-authority-fixture";
import { proofProjectAt } from "./installed-file-proof-catalogs";
import { startPrompt } from "./installed-first-start";
import { createTree } from "./tree";

test("the isolated SDK first-start grant distinguishes the synced tip, first task and exact prior phase", async () => {
  const tree = createTree("first-start-scope-");
  try {
    const { stageB } = await handoffFixture(tree, "files");
    const prior = stageB.pickup.scope;
    const confirmation = { ...prior.confirmation, spec: "alpha", phase: "2", fresh: true } as const;
    const start = { ...prior, confirmation, request: "resume alpha 2", firstStart: { step: "start", prior: "1" } } as const;
    const pin = ["original"];
    const prompt = startPrompt(start, pin);
    expect(prompt).toContain("Yes, start");
    expect(prompt).not.toContain("Yes, sync");
    expect(startPrompt({ ...start, firstStart: { step: "sync", prior: "1" } }, pin)).toContain("Yes, sync");
    expect(startPrompt({ ...start, firstStart: { step: "start", prior: "3" } }, pin)).toBeUndefined();
    expect(startPrompt({ ...start, firstStart: undefined }, pin)).toBeUndefined();
    for (const delta of [{ docs: "branch" }, { plan: "joined" }, { spec: "beta" }, { phase: "1" }, { fresh: undefined }] as const)
      expect(startPrompt({ ...start, confirmation: { ...confirmation, ...delta } }, pin)).toBeUndefined();
    expect(startPrompt(start, ["other"])).not.toBe(prompt);
    expect(startPrompt({ ...start, confirmation: { ...confirmation, head: "c".repeat(40) } }, pin)).not.toBe(prompt);
  } finally { tree.cleanup(); }
});

test("first-start mode cannot authorize a default, parallel, sender or launch checkout", () => {
  const tree = createTree("first-start-project-");
  try {
    const root = realpathSync(tree.root);
    const env = { PROOF_FIRST_START: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" };
    let reads = 0;
    const trap: Runner = { run() { reads++; throw Error("unexpected Git read"); } };
    for (const mode of [false, true, "parallel"] as const)
      expect(() => proofProjectAt(root, join(root, "peer"), env, trap, mode)).toThrow();
    expect(() => proofProjectAt(root, join(root, "pilot"), env, trap, "first-start")).toThrow();
    expect(reads).toBe(0);
  } finally { tree.cleanup(); }
});
