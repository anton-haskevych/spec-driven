import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseCommand } from "../commands/phase";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { noteDigest } from "../plan/ops/note-baseline";
import { noteEdit } from "../plan/ops/phase-state";
import { phaseDoc } from "./record-factories";
import { createTree, type Tree } from "./tree";
import { phaseDeps } from "./command-deps";


describe("noteEdit", () => {
  const on = (phase: PhaseDoc) => ({ basedOn: { note: noteDigest(phase.handoff), tip: "t1" } });
  const edit = (phase = phaseDoc(), note?: string) => noteEdit({ spec: "checkout", phase: "1", ...(note === undefined ? {} : { note }), at: "T1", by: "s1", ...on(phase) })(phase);

  test("writes the note without its questions, and says how long it is", () => {
    expect(edit(undefined, "# In-flight\n\nPick up here.\n\n## Needs you\n- Parked T0: x?\n")).toMatchObject({
      phase: { handoff: { at: "T1", by: "s1", note: "# In-flight\n\nPick up here.\n" } },
      line: "note: phase 1 · hand-off note (3 lines)",
    });
  });

  test("a repeated note preserves a new writer, the same writer is idempotent, and clearing removes it", () => {
    const noted = phaseDoc({ handoff: { at: "T0", by: "s0", note: "same\n" } });
    expect(edit(noted, "same\n")).toEqual({ unchanged: "note: phase 1 already has this hand-off note" });
    const actor = { ref: { source: { runtime: "codex", key: "local" } as const, id: "s1" }, host: "laptop" };
    const write = noteEdit({ spec: "checkout", phase: "1", by: "s1", at: "T1", note: "same\n", ...on(noted) }, actor);
    const saved = write(noted);
    expect(saved).toMatchObject({ phase: { handoff: { actor, by: "s1", at: "T1" } } });
    if ("phase" in saved) expect(write(saved.phase)).toHaveProperty("unchanged");
    expect(edit()).toEqual({ unchanged: "note: phase 1 has no hand-off note" });
    const cleared = edit(noted);
    expect("phase" in cleared && cleared.phase.handoff).toBeUndefined();
  });

  test("an edit that an older version saved changes only its own author's note, and not a newer one", () => {
    const by = "s1", old = noteEdit({ spec: "checkout", phase: "1", at: "2026-12-11T12:00:00Z", by }), note = (at: string, author: string) => phaseDoc({ handoff: { at, by: author, note: "Left" } });
    expect(old(note("2026-12-11T11:00:00Z", by))).toHaveProperty("phase");
    for (const kept of [note("2026-12-11T11:00:00Z", "successor"), note("2026-12-11T13:00:00Z", by)]) expect(old(kept)).toMatchObject({ final: true });
  });
});

describe("phase note on a spec in files", () => {
  let tree: Tree | undefined;
  afterEach(() => tree?.cleanup());

  function spec(): Tree {
    tree = createTree("spec-note-");
    tree.spec("demo", {
      "progress.md": "## Phases\n- [ ] Phase 1 — One → `phases/phase-1-one.md`\n",
      "ledger/INDEX.md": "# Ledger\n",
      "phases/phase-1-one.md": "# Phase 1 — One\n\n- [ ] a\n",
      "in-flight/phase-1.md": "# old\n\nold\n\n## Needs you\n- Parked T0: Ship?\n",
    });
    tree.write("note.md", "# In-flight — phase 1\n\nPick up here.\n");
    return tree;
  }

  test("overwrites the phase's in-flight file and keeps its questions; clearing keeps only them", async () => {
    const dir = spec().root;
    const file = join(dir, "docs/specs/demo/in-flight/phase-1.md");
    expect(await phaseCommand(dir, ["note", "demo", "1", "--file", join(dir, "note.md")], phaseDeps())).toBe("note: phase 1 · in-flight/phase-1.md written; commit it with the hand-off");
    expect(readFileSync(file, "utf8")).toBe("# In-flight — phase 1\n\nPick up here.\n\n## Needs you\n- Parked T0: Ship?\n");
    expect(await phaseCommand(dir, ["note", "demo", "1", "--clear"], phaseDeps())).toBe("note: phase 1 · in-flight/phase-1.md written; commit it with the hand-off");
    expect(readFileSync(file, "utf8")).toBe("# In-flight — phase 1\n\n## Needs you\n- Parked T0: Ship?\n");
  });

  test("a note with nothing pending is removed by --clear; bad usage is named", async () => {
    const dir = spec().root;
    const file = join(dir, "docs/specs/demo/in-flight/phase-1.md");
    Bun.write(file, "# old\n\nold\n");
    expect(await phaseCommand(dir, ["note", "demo", "1", "--clear"], phaseDeps())).toBe("note: phase 1 · in-flight/phase-1.md removed");
    expect(existsSync(file)).toBe(false);
    expect(await phaseCommand(dir, ["note", "demo", "1"], phaseDeps())).toBe("usage: phase note <spec> <phase> --file <note.md> | --clear");
  });
});
