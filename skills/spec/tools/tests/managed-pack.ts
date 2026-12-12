import { expect, test } from "bun:test";
import { readFileSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { managedPack } from "../context/managed-pack";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { readers, type Fixture } from "./managed-pickup";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { joinedFiles } from "./tree";

const branch = "feat/alpha";
const note = "Resume the second task.";
const phases = [phaseDoc({ title: "Other" }), phaseDoc({
  id: "2", title: "Chosen", playbook: "phase-rule", tasks: [task({ id: "2.1", text: "Board task" })],
  handoff: { note, by: "previous", at: "2026-12-11T21:00:00Z" },
})];

function publish(repo: Fixture, runner: Runner, joined: boolean, { fresh = false, layout = RECORD_LAYOUT, group = false } = {}) {
  const docs = joined ? "main" : "branch";
  const write = (file: string, text: string) => repo.write("docs/specs/alpha/" + file, text);
  joinedFiles(repo, phases);
  if (!joined) write("progress.md", "- [ ] Phase 1 — Other (phases/phase-1.md)\n- [ ] Phase 2 — Chosen (phases/phase-2.md)\n");
  write("phases/phase-2.md", "---\nneeds: []\nplaybook: phase-rule\n---\n# Phase 2\nEdit `src/alpha.ts`.\n## Deliverables\n- [ ] File task\n");
  if (!fresh) write("in-flight/phase-2.md", joined ? "Frozen note" : note);
  write("ledger/INDEX.md", "- `decision-focus.md` — [phase 2] — Chosen rule\n");
  repo.write("AGENTS.md", "# Guidance\n");
  repo.write("docs/specs/_playbook/phase-rule.md", "---\nmatch: { tags: [other] }\n---\nChosen playbook.\n");
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + (joined ? "\nboard:\n  record: on" : "") + "\n---\n");
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  if (!fresh) {
    repo.write("src/alpha.ts", "code");
    repo.commitAll("work");
  }
  repo.git("push", "-q", "origin", branch);
  if (joined) {
    const port = gitRecordPort(gitAt(repo.dir, runner));
    if (!port) throw Error("missing record port");
    const recordPhases = group ? phases.map(phase => ({ ...phase, pr: "default" })) : phases;
    const files = Object.entries(joinedDocs("alpha", recordPhases, { layout }))
      .map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
    const commit = port.commit({ kind: "absent" }, files, "join");
    if (!commit.ok) throw Error(commit.reason);
    expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  }
  return { spec: "alpha", phase: "2", branch, head: repo.git("rev-parse", "HEAD"), defaultBranch: "main", docs } as const;
}

export function managedPackChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  ignoredChecks(fixture, runner, asyncRunner);
  boardChecks(fixture, runner, asyncRunner);
  restoredChecks(fixture, runner, asyncRunner);
  verifiedChecks(fixture, runner, asyncRunner);
  lateChecks(fixture, runner, asyncRunner);
}

function ignoredChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test.each(["legacy", "other phase", "linked legacy", "linked playbook", "playbook", "reference", "lesson"])(
    "managed packs reject ignored %s content in an otherwise clean checkout", async kind => {
      const repo = fixture();
      const cwd = realpathSync(repo.dir);
      const stageB = kind === "reference" || kind === "lesson";
      const mode = stageB ? "execute" as const : "resume" as const;
      const target = { ...publish(repo, runner, false), mode };
      const file = kind === "other phase" ? "alpha/in-flight/phase-1.md"
        : kind.includes("playbook") ? "_playbook/local.md" : kind === "reference" ? "alpha/code-map.md"
        : kind === "lesson" ? "_ledger/local.md" : "alpha/in-flight.md";
      const path = "docs/specs/" + file;
      const text = kind.includes("playbook") ? "---\nmatch: { status: [active] }\n---\nExternal marker"
        : kind === "lesson" ? "---\npaths: [src/**]\n---\n# External marker" : "External marker";
      repo.write(".git/info/exclude", path + "\n");
      if (kind.startsWith("linked ")) {
        const external = join(cwd, "../external-fixture.md");
        writeFileSync(external, text);
        symlinkSync(external, join(cwd, path));
      } else repo.write(path, text);
      expect(repo.git("status", "--porcelain")).toBe("");
      const prepared: string[] = [];
      const result = await managedPack(cwd, target, readers(repo, runner, asyncRunner, false), () => prepared.push("prepared"));
      expect(result.ok).toBeFalse();
      expect(JSON.stringify(result)).not.toContain("External marker");
      expect(prepared).toBeEmpty();
    }, 60_000);
}

function boardChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test("joined board notes retain committed PR and legacy guidance, including an older file fallback", async () => {
    const repo = fixture();
    const cwd = realpathSync(repo.dir);
    repo.write("docs/specs/alpha/in-flight/pr-default.md", "Published PR guidance.");
    repo.write("docs/specs/alpha/in-flight.md", "Published legacy guidance.");
    const target = { ...publish(repo, runner, true, { layout: 2, group: true }), mode: "resume" } as const;
    repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: ~/other-trees\n---\n");
    const result = await managedPack(cwd, target, readers(repo, runner, asyncRunner, true));
    if (!result.ok) throw Error(result.reason);
    expect(result.value.pack).toContain("Board: live");
    expect(result.value.pack).toContain("Settings: docs on main");
    expect(readFileSync(join(cwd, ".git/spec-driven/local.md"), "utf8")).toContain("~/other-trees");
    expect(result.value.pack).toContain("Published PR guidance.");
    expect(result.value.pack).toContain("Published legacy guidance.");
    expect(result.value.pack).toContain("Frozen note");
    expect(result.value.pack).not.toContain(note);
  }, 60_000);

  test("a live board note cannot vouch for an ignored PR note through a linked directory", async () => {
    const repo = fixture();
    const cwd = realpathSync(repo.dir);
    const target = { ...publish(repo, runner, true, { fresh: true, group: true }), mode: "resume" } as const;
    const deps = readers(repo, runner, asyncRunner, true);
    const control = await managedPack(cwd, target, deps);
    if (!control.ok) throw Error(control.reason);
    expect(control.value.pack).toContain(note);
    repo.write(".git/info/exclude", "docs/specs/alpha/in-flight\n");
    repo.write(".git/other/pr-default.md", "External group note.");
    symlinkSync(join(cwd, ".git/other"), join(cwd, "docs/specs/alpha/in-flight"), "dir");
    expect(repo.git("status", "--porcelain")).toBe("");
    const result = await managedPack(cwd, target, deps);
    expect(result.ok).toBeFalse();
    expect(JSON.stringify(result)).not.toContain("External group note");
  }, 60_000);
}

function restoredChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test.each(["alpha/in-flight/phase-2.md", "_playbook/phase-rule.md", "alpha/ledger/INDEX.md", "_ledger/rule.md"])(
    "restoring %s before verification cannot validate content read during pickup", async file => {
      const repo = fixture();
      const cwd = realpathSync(repo.dir);
      repo.write("docs/specs/_ledger/rule.md", "---\npaths: [src/**]\n---\n# Published lesson\n");
      const target = { ...publish(repo, runner, false), mode: "execute" } as const;
      const path = "docs/specs/" + file;
      const original = readFileSync(join(cwd, path), "utf8");
      let swapped = false;
      const deps = readers(repo, { run(argv, options) {
        if (swapped && argv.includes("ls-tree") && argv.includes(path)) {
          repo.write(path, original);
          swapped = false;
        }
        return runner.run(argv, options);
      } }, asyncRunner, false);
      const read = deps.read;
      deps.read = async () => {
        const inputs = await read();
        repo.write(path, original.replace(/Resume the second task|Chosen playbook|Chosen rule|Published lesson/, "Unverified text"));
        swapped = true;
        return inputs;
      };
      const result = await managedPack(cwd, target, deps);
      expect(swapped).toBeFalse();
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(result.ok).toBeFalse();
      expect(JSON.stringify(result)).not.toContain("Unverified text");
    }, 60_000);
}

function verifiedChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test.each(["files", "joined"])("managed packs keep the verified target through both stages (%s)", async (kind) => {
    const joined = kind === "joined";
    const repo = fixture();
    const cwd = realpathSync(repo.dir);
    const target = publish(repo, runner, joined);
    let doctors = 0;
    const deps = readers(repo, { run(argv, options) {
      if (argv.includes("check-attr")) doctors++;
      return runner.run(argv, options);
    } }, asyncRunner, joined);
    const before = repo.git("ls-remote", "origin");
    const resume = { ...target, mode: "resume" } as const;
    const stageA = await managedPack(cwd, resume, deps);
    if (!stageA.ok) throw Error(stageA.reason);
    if (stageA.value.kind !== "orientation" || !stageA.value.confirmation) throw Error("missing orientation");
    const { confirmation, pack } = stageA.value;
    expect(pack).toContain('<spec-pack spec="alpha" mode="resume">');
    expect(pack).toContain("### Next chunk: Phase 2 — Chosen");
    for (const text of ["Chosen playbook.", note, joined ? "Board task" : "File task"]) expect(pack).toContain(text);
    expect(pack).not.toMatch(/Frozen note|### Phase entry|Chosen rule|Picked:|spec\.ts|local-pilot/);
    expect(pack).toContain("Stop");
    expect(readdirSync(join(cwd, ".git/spec-board/claims"))).toEqual([]);
    expect(readdirSync(join(cwd, ".git/spec-board")).filter((name) => name.startsWith("entry-"))).toEqual([]);
    expect(repo.git("ls-remote", "origin")).toBe(before);
    const confirmed = { ...resume, confirmation };
    expect((await managedPack(cwd, { ...confirmed, confirmation: { ...confirmation, phase: "1" } }, deps)).ok).toBeFalse();
    expect(doctors).toBe(0);
    for (const input of [confirmed, { ...target, mode: "execute" } as const]) {
      const result = await managedPack(cwd, input, deps);
      if (!result.ok) throw Error(result.reason);
      const { pack } = result.value;
      expect(result.value).toMatchObject({ kind: "ready", mode: input.mode });
      expect(pack).toContain('<spec-pack spec="alpha" mode="execute">');
      expect(pack).toContain("Picked: Phase 2 — Chosen");
      for (const text of ["Chosen rule", "`AGENTS.md`", note]) expect(pack).toContain(text);
      expect(pack).toContain(joined ? "Board task" : "File task");
      if (joined) {
        expect(pack).toContain("Board: live");
        expect(pack).not.toMatch(/Frozen note|File task|run join/i);
      }
    }
    expect(doctors).toBe(2);
    expect(repo.git("ls-remote", "origin")).toBe(before);
    expect(repo.git("status", "--porcelain")).toBe("");
  }, 60_000);
}

function lateChecks(fixture: () => Fixture, runner: Runner, asyncRunner: AsyncRunner) {
  test("managed packs preserve an explicit fresh file start without inventing a handoff", async () => {
    const repo = fixture();
    const cwd = realpathSync(repo.dir);
    const target = { ...publish(repo, runner, false, { fresh: true }), fresh: true, mode: "execute" } as const;
    const evidence: string[] = [];
    const result = await managedPack(cwd, target, readers(repo, runner, asyncRunner, false), (pickup, { phase }, inputs) => {
      if (pickup.fresh) evidence.push(phase.id, inputs.base.sha);
    });
    if (!result.ok) throw Error(result.reason);
    expect(evidence).toEqual([target.phase, target.head]);
    expect(result.value).toMatchObject({ kind: "ready", fresh: true });
    expect("note" in result.value).toBeFalse();
    expect(result.value.pack).toContain("Picked: Phase 2 — Chosen");
    expect(result.value.pack).toContain("### In-flight (raw) — Complete\n(none)");
  }, 60_000);

  test.each(["session", "origin", "phase"])("managed packs discard prepared guidance after a late %s change", async (change) => {
    const repo = fixture();
    const cwd = realpathSync(repo.dir);
    const target = { ...publish(repo, runner, false), mode: "execute" } as const;
    let prepared = false;
    const deps: OwnershipDeps = readers(repo, { run(argv, options) {
      if (argv.includes("check-attr")) {
        prepared = true;
        if (change === "session") deps.own = { ...claimant, id: "different" };
        if (change === "phase") repo.write("docs/specs/alpha/phases/phase-2.md", "# Changed during preparation\n");
      }
      if (change === "origin" && prepared && argv.includes("ls-remote")) return { code: 0, stdout: "", stderr: "" };
      return runner.run(argv, options);
    } }, asyncRunner, false);
    const result = await managedPack(cwd, target, deps);
    expect(prepared).toBeTrue();
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining(change === "phase" ? "checkout" : change) });
    expect("value" in result).toBeFalse();
  }, 60_000);
}
