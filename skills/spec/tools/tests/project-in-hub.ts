import { realpathSync } from "node:fs";
import { join } from "node:path";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { FILES_LAYOUT } from "../mainline/committed-files";
import { storeStep } from "../record/confirmed";
import { blobVersion, serializeDoc } from "../record/document";
import { hubFolder, valueOf } from "./hub-fixture";
import { createTree } from "./tree";

// What a stubbed `git remote get-url origin` says makes this the project (stub-runner.ts, STUB_ORIGIN).
export const PROJECT = "example.test/o/r";

// A folder for one clone, and a hub that everything in this process uses meanwhile.
export function projectInHub(prefix: string) {
  const home = hubFolder(), tree = createTree(prefix), before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  return {
    root: realpathSync(tree.root), hub: home.open(),
    [Symbol.dispose]() {
      if (before === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = before;
      home[Symbol.dispose]();
      tree.cleanup();
    },
  };
}

// What a round of the sync leaves behind that found everything current, with main and its documents at this commit.
export function saw(hub: Hub, tip: string, at: number) {
  hub.db.run("PRAGMA query_only = OFF");
  hub.db.run(`INSERT INTO synced (project, record_at, claims_at, main_at, tried_at, prs_at, prs_tried_at, main_name, main_tip) VALUES (?1, ?2, ?2, ?2, ?2, ?2, ?2, 'main', ?3)
    ON CONFLICT (project) DO UPDATE SET record_at = ?2, claims_at = ?2, main_at = ?2, tried_at = ?2, main_tip = ?3, docs_tip = ?3`, [PROJECT, at, tip]);
  hub.db.run("PRAGMA query_only = ON");
}

interface Seed {
  main: string;
  at: number;
  // Main's documents, and those on the board.
  files: ReadonlyMap<string, string>;
  record: { tip: string; docs: Record<string, unknown> };
}

export function seedProject(hub: Hub, root: string, { main, at, files, record }: Seed) {
  valueOf(bookkeeping.rememberClone(hub, { commonDir: join(root, ".git"), mainDir: root, origin: "https://example.test/o/r.git" }));
  saw(hub, main, at);
  valueOf(bookkeeping.keepMainDocuments(hub, PROJECT, { was: null, tip: main, layout: FILES_LAYOUT, files }));
  const changes = Object.entries(record.docs).map(([path, doc]) => ({ path, text: serializeDoc(doc), version: blobVersion(serializeDoc(doc)) }));
  valueOf(storeStep(hub, PROJECT, { from: undefined, tip: record.tip, events: [], landed: [], documents: { all: true, changes } }));
}
