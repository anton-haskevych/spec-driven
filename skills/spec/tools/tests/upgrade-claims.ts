import { expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { readHolder } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../commands/managed-ownership";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { NativeClaimApproval } from "../runtime/codex/native-claim";
import { nativeClaimReceipt } from "../runtime/codex/native-claim-recovery";
import { relocateWriter, type RelocationPort } from "../runtime/codex/writer-relocation";
import { legacyWriterRefusal } from "../runtime/legacy-writer";
import { historyDirectory, releaseArchive } from "../runtime/native-claim-archive";
import type { SessionSnapshot } from "../runtime/sessions";
import * as original from "../runtime/writer-contract";
import type { DrainedRequest, transitionDrained } from "../runtime/writer-drained";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimDeps, claimPath, releaseOf, take, target } from "./claims-managed-fixture";
import type { WorkingCopy } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { runtimeSession } from "./runtime-claim-factories";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function pair(claude: string, codex: string): [original.WriterInstallation, original.WriterInstallation] {
  return [
    { source: CLAUDE_CODE_SOURCE, candidate: unwrap(inspectCandidate(claude)) },
    { source: LOCAL_CODEX, candidate: unwrap(inspectCandidate(codex)) },
  ];
}

async function loadPatchUpdate(root: string) {
  const peer = join(root, "claude");
  copyCandidateFiles(peer);
  const previous = pair(peer, join(import.meta.dir, "../../../.."));
  const codex = join(root, "codex-next");
  const claude = join(root, "claude-next");
  cpSync(peer, codex, { recursive: true });
  const version = previous[0].candidate.version;
  const next = version.replace(/\d+$/, patch => String(Number(patch) + 1));
  for (const path of [".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json"]) {
    const file = join(codex, path);
    writeFileSync(file, readFileSync(file, "utf8").replace(JSON.stringify(version), JSON.stringify(next)));
  }
  cpSync(codex, claude, { recursive: true });
  const installations = pair(claude, codex);
  expect(installations[0].candidate.version).toBe(next);
  expect(installations[0].candidate.revision).not.toBe(previous[0].candidate.revision);
  const runtime = join(codex, "skills/spec/tools/runtime");
  const updated: typeof original = await import(join(runtime, "writer-contract.ts"));
  const transition: typeof transitionDrained = (await import(join(runtime, "writer-drained.ts"))).transitionDrained;
  function recovery(writer: Pick<original.WriterContext, "projectDir" | "own" | "runner">, snapshot: SessionSnapshot,
    generation: string, originKey: string) {
    const { projectDir: cwd, own, runner } = writer;
    const common = join(cwd, ".git");
    const holder = readHolder(gitAt(cwd, runner), hostname());
    const actor = { cwd, common, own, holder, installations, selectionId: "upgrade", executionPath: join(codex, "skills/spec/SKILL.md") };
    return (action: DrainedRequest["action"], duringApproval?: () => void) => transition({ action, generation, originKey }, {
      runner, inspectCandidate,
      async observe() { return { ok: true, value: { actor, snapshot, startDirs: new Map() } }; },
      async authorize() { duringApproval?.(); return { ok: true, value: true }; },
    });
  }
  return { previous, peer, installations, updated, recovery };
}

const preview = { ...target, action: "release" } as const;
const ref = claimRef(target.spec, target.phase);

export async function nativeUpgrade(repo: WorkingCopy, id: string, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const common = join(cwd, ".git");
  const floor = join(common, "spec-board/writer-floor.json");
  const { generation, originKey }: Pick<DrainedRequest, "generation" | "originKey"> = JSON.parse(readFileSync(floor, "utf8"));
  const { installations, recovery } = await loadPatchUpdate(cwd + "-upgrade");
  const own = { source: LOCAL_CODEX, id };
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd, status: "busy" })],
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
  };
  const move = recovery({ projectDir: cwd, own, runner }, snapshot, generation, originKey);
  return {
    async held() {
      const original = readFileSync(floor, "utf8");
      for (const action of ["rollback", "rebind"] as const) {
        expect((await move(action)).ok).toBeFalse();
        expect(readFileSync(floor, "utf8")).toBe(original);
        expect(legacyWriterRefusal(cwd, runner)).toBeDefined();
      }
    },
    async rollback() {
      expect(unwrap(await move("rollback"))).toBeTrue();
      expect(existsSync(floor)).toBeFalse();
      expect(legacyWriterRefusal(cwd, runner)).toBeUndefined();
    },
  };
}

async function fixture(repo: WorkingCopy, runner: Runner) {
  const cwd = realpathSync(repo.dir);
  const { previous, peer, installations, updated, recovery } = await loadPatchUpdate(cwd + "-packages");
  const common = join(cwd, ".git");
  const floor = join(common, "spec-board/writer-floor.json");
  const mirror = join(cwd, claimPath);
  const tip = () => repo.git("ls-remote", "--refs", "origin", ref).split("\t")[0]!;
  const own = { source: LOCAL_CODEX, id: "owner" };
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd, status: "busy" })],
    coverage: previous.map(({ source }) => ({ source, state: "complete" })),
  };
  const git = gitAt(cwd, runner);
  const holder = readHolder(git, hostname());
  const originKey = unwrap(claimOriginKey(git));
  if (!originKey) throw Error("missing fixture origin");
  const writer = { projectDir: cwd, runner, own, installations: previous, inspectCandidate,
    refreshSessions: async () => ({ ok: true, value: snapshot } as const) };
  const generation = unwrap(await withWorkspaceLease(cwd, runner, verifyLease =>
    original.activateWriter({ ...writer, verifyLease }, snapshot, true)));
  const initial = readFileSync(floor, "utf8");
  const claims = claimDeps(cwd, runner, true, own);
  function ownership(contract: typeof original, installed: original.WriterInstallation[], expected: string): OwnershipDeps {
    return { ...claims, holder, async read() {
      const read = await claims.read();
      if (read.ok) read.value.snapshot = snapshot;
      return read;
    }, verifyWriter: verifyLease => contract.verifyWriter({ ...writer, installations: installed, verifyLease }, expected) };
  }
  const prior = ownership(original, previous, generation);
  const upgraded = (expected: string) => ownership(updated, installations, expected);
  const move = recovery(writer, snapshot, generation, originKey);
  const rollback = () => withWorkspaceLease(cwd, runner, verifyLease =>
    original.rollbackWriter({ ...writer, verifyLease }, snapshot, generation));
  const relocate = async (moved: string) => {
    const relocated = pair(moved, previous[1].candidate.root);
    const port: RelocationPort = {
      async sessions() { return { ok: true, value: { own, initial: snapshot, refreshSessions: writer.refreshSessions } }; },
      async readHost(_, source) {
        const { root, version, revision } = relocated[source.runtime === "claude" ? 0 : 1].candidate;
        const plugin = { id: "spec-driven@test", root, version, enabled: true };
        const loaded = { kind: "codex-skill", path: join(root, "skills/spec/SKILL.md"), revisionAtLoad: revision } as const;
        return { ok: true, value: { cwd, source, state: "complete", installations: [plugin],
          sessions: source.runtime === "claude" ? [] : [{ ref: own, cwd, loaded: [loaded] }] } };
      },
    };
    expect(unwrap(await relocateWriter({ cwd, own, generation }, port, runner))).toBeTrue();
    return ownership(original, relocated, generation);
  };
  return { cwd, common, own, holder, originKey, previous, peer, generation, floor, initial, mirror, tip, prior, upgraded, move, rollback, relocate };
}

export async function checkUpgradeClaims(repo: WorkingCopy, isolated: Runner) {
  const pushes: string[] = [];
  const runner: Runner = { run(argv, options) {
    const result = isolated.run(argv, options);
    if (argv[1] !== "push") return result;
    pushes.push(argv.at(-1)!);
    return pushes.length === 1 ? { code: 1, stdout: "", stderr: "reply lost" } : result;
  } };
  const { cwd, peer, generation, floor, initial, mirror, tip, prior, upgraded, move, rollback, relocate } = await fixture(repo, runner);
  const changed = upgraded(generation);

  expect(await managedOwnership(cwd, take, prior)).toMatchObject({ ok: false, reason: expect.stringContaining("outcome unknown") });
  const sha = tip();
  expect(sha).not.toBe("");
  const held = async (bytes?: string) => {
    for (const action of ["rollback", "rebind"] as const) {
      expect((await move(action)).ok).toBeFalse();
      expect(readFileSync(floor, "utf8")).toBe(initial);
      expect(existsSync(mirror) ? readFileSync(mirror, "utf8") : undefined).toBe(bytes);
      expect(tip()).toBe(sha);
      expect(pushes).toEqual([sha + ":" + ref]);
      expect(legacyWriterRefusal(cwd, runner)).toBeDefined();
    }
  };
  expect((await managedOwnership(cwd, take, changed)).ok).toBeFalse();
  await held();
  expect(unwrap(await managedOwnership(cwd, take, prior))).toBe("recovered");
  const recovered = unwrap(await previewOwnership(cwd, preview, prior));
  expect(recovered.remote?.sha).toBe(sha);
  expect(recovered.local?.record.originClaimSha).toBe(sha);
  const bytes = JSON.stringify({ ...recovered.local?.record, extension: { preserve: true } }, null, 2) + "\n";
  writeFileSync(mirror, bytes);
  const exact = releaseOf(unwrap(await previewOwnership(cwd, preview, prior)));
  expect((await managedOwnership(cwd, releaseOf(recovered), prior)).ok).toBeFalse();
  expect((await managedOwnership(cwd, exact, changed)).ok).toBeFalse();
  expect(await rollback()).toMatchObject({ ok: false, reason: "qualified origin claims remain" });

  const moved = peer + "-relocated";
  renameSync(peer, moved);
  expect((await managedOwnership(cwd, exact, prior)).ok).toBeFalse();
  await held(bytes);
  const resumed = await relocate(moved);
  expect(readFileSync(floor, "utf8")).toBe(initial.replace(peer, moved));
  expect(readFileSync(mirror, "utf8")).toBe(bytes);
  expect(tip()).toBe(sha);
  const refreshed = releaseOf(unwrap(await previewOwnership(cwd, preview, resumed)));
  expect(refreshed).toEqual(exact);
  expect(unwrap(await managedOwnership(cwd, refreshed, resumed))).toBe("released");
  expect(tip()).toBe("");
  expect(existsSync(mirror)).toBeFalse();
  expect(pushes).toEqual([sha + ":" + ref, ":" + ref]);

  const next = unwrap(await move("rebind"));
  if (typeof next !== "string") throw Error("expected a new writer generation");
  expect(next).not.toBe(generation);
  const current = upgraded(next);
  expect(unwrap(await managedOwnership(cwd, take, current))).toBe("taken");
  const replacement = releaseOf(unwrap(await previewOwnership(cwd, preview, current)));
  const fresh = tip();
  const local = readFileSync(mirror, "utf8");
  expect(fresh).not.toBe(sha);
  expect((await managedOwnership(cwd, replacement, resumed)).ok).toBeFalse();
  expect((await managedOwnership(cwd, replacement, changed)).ok).toBeFalse();
  expect((await managedOwnership(cwd, exact, current)).ok).toBeFalse();
  expect(tip()).toBe(fresh);
  expect(readFileSync(mirror, "utf8")).toBe(local);
  expect(pushes).toHaveLength(3);
  expect(unwrap(await managedOwnership(cwd, replacement, current))).toBe("released");
}

export async function checkRetainedReceipt(repo: WorkingCopy, runner: Runner) {
  const { cwd, common, own, holder, originKey, previous, peer, generation, floor, initial, mirror, tip, prior, move, rollback } =
    await fixture(repo, runner);
  expect(unwrap(await managedOwnership(cwd, take, prior))).toBe("taken");
  const release = releaseOf(unwrap(await previewOwnership(cwd, preview, prior)));
  const { root, revision } = previous[1].candidate;
  const selectionId = "handoff";
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([own, selectionId, release.action, target.spec, target.phase]), "hex");
  const name = "native-claim-" + key + ".json";
  const file = join(common, "spec-board", name);
  const scope: NativeClaimApproval = {
    cwd, common, own, holder, originKey, runtime: "codex", claudeRoot: peer, codexRoot: root, revision,
    executionPath: join(root, "skills/spec-handoff/SKILL.md"), selectionId, binding: "b".repeat(64),
    operation: { ...release, generation },
  };
  const receipt = nativeClaimReceipt(scope, repo.git("rev-parse", "HEAD"), tip(), readFileSync(mirror, "utf8"));
  writeFileSync(file, receipt);
  expect(unwrap(await managedOwnership(cwd, release, prior))).toBe("released");
  expect(tip()).toBe("");
  expect(existsSync(mirror)).toBeFalse();
  for (const action of ["rollback", "rebind"] as const) {
    expect((await move(action)).ok).toBeFalse();
    expect(readFileSync(floor, "utf8")).toBe(initial);
    expect(readFileSync(file, "utf8")).toBe(receipt);
  }
  expect((await rollback()).ok).toBeFalse();
  expect(readFileSync(floor, "utf8")).toBe(initial);

  const history = historyDirectory(common);
  mkdirSync(history);
  const archive = join(history, name);
  const evidence = releaseArchive(scope, name, receipt);
  writeFileSync(archive, evidence);
  const changed = receipt + "\n";
  expect((await move("rebind", () => writeFileSync(file, changed))).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(changed);
  expect(readFileSync(floor, "utf8")).toBe(initial);
  writeFileSync(file, receipt);
  const next = unwrap(await move("rebind"));
  expect(next).not.toBe(generation);
  expect(existsSync(file)).toBeFalse();
  expect(readFileSync(archive, "utf8")).toBe(evidence);
  expect((await managedOwnership(cwd, take, prior)).ok).toBeFalse();
  expect(tip()).toBe("");
  expect(existsSync(mirror)).toBeFalse();
}
