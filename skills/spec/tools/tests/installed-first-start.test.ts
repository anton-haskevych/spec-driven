import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import { proofProjectAt } from "./installed-file-proof-catalogs";
import { createTree } from "./tree";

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
