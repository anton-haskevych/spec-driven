import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { PickupConfirmation } from "../commands/managed-pickup";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { rememberEntry } from "../runtime/codex/managed-entry-intent";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { runSharedCycle, type SharedCycleDeps } from "../runtime/codex/shared-cycle";
import { selectCodexSharedRequest } from "../runtime/codex/shared-request";
import { legacyClaudeRef } from "../sessions/own";
import { holder } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { fakeCheckout } from "./command-deps";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { asyncStubRunner, notARepoRunner } from "./stub-runner";
import { createTree } from "./tree";

const target = { spec: "alpha", phase: "1", docs: "main", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main" } as const;
const common = { target, generation: crypto.randomUUID(), shared: true } as const;
const unexpected = async (): Promise<never> => { throw Error("unexpected request"); };

test.each(["confirm", "sync"] as const)("a native turn and installed pair are required before %s", async (action) => {
  const tree = createTree("shared-cycle-");
  try {
    const cwd = realpathSync(tree.root);
    const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
    const claudeRoot = join(cwd, "claude");
    copyCandidateFiles(claudeRoot);
    const assets = inspectCandidate(codexRoot);
    if (!assets.ok) throw Error(assets.reason);
    const { revision } = assets.value;
    const own = { id: "current", source: LOCAL_CODEX };
    const args = ["--request", "resume alpha 1", "--revision", revision, "--skill", join(codexRoot, "skills/spec/SKILL.md")];
    const request = { ...common, runtime: "codex", cwd, expectedOwn: own, codexRoot, claudeRoot, revision, args } as const;
    const confirmation: PickupConfirmation = {
      ...target, cwd, own, holder, plan: "files", main: "c".repeat(40), recordHead: null, originKey: "origin",
    };
    const thread = nativeThread(own.id, cwd);
    const active = { type: "active", activeFlags: [] };
    thread.thread.status = active;
    let data = [{ id: "first", status: "inProgress" }];
    const rpc: ProbeRpc = { close() {}, async request(method) {
      if (method === "thread/read") return { ok: true, value: thread };
      if (method === "thread/turns/list") return { ok: true, value: { data, nextCursor: null } };
      throw Error("unexpected RPC");
    } };
    const daemon = { status: "running", socketPath: "/fixture/daemon.sock", appServerVersion: "0.177.1", cliVersion: "0.177.1" };
    const probe = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]);
    const { runner } = fakeCheckout({ commonDir: join(cwd, ".git") });
    const actions: string[] = [];
    const deps: SharedCycleDeps = {
      runner, edit: unexpected, claude: unexpected,
      async sync({ operation }, result) {
        if (!result.ok || result.value.kind !== "sync") throw Error("missing sync proof");
        actions.push("sync " + operation.action + " " + operation.orientationTurn);
        return { ok: false, reason: "private " + cwd, stage: "sync", partialClaim: { local: claimDocument({ workspace: cwd }) } };
      },
      codex: (input) => selectCodexSharedRequest(input, {
        runner: probe, env: { CODEX_THREAD_ID: own.id }, connect: async () => ({ ok: true, value: rpc }),
      }),
      async enter({ operation }) {
        actions.push(operation.action);
        if (operation.action !== "resume") return {
          ok: false, reason: "private " + cwd, partialClaim: { local: claimDocument({ workspace: cwd }) },
        };
        const details = action === "sync"
          ? { syncRequired: "required", syncPin: { ...confirmation, attempt: crypto.randomUUID() } } : { confirmation };
        const value = { kind: "orientation", pack: "Stage A", title: "Title", note: "private", ...details } as const;
        const saved = await rememberEntry(cwd, operation, value, {
          own, holder, runner, read: unexpected, now: () => "now", verifyWriter: (verify) => verify(),
        });
        return saved.ok ? { ok: true, value } : saved;
      },
    };
    const first = await runSharedCycle({ ...request, action: "resume" }, deps);
    if (!first.ok || first.value.kind !== "orientation") throw Error("missing orientation");
    expect(JSON.stringify(first)).not.toContain(cwd);
    expect(JSON.stringify(first)).not.toContain("private");
    if (action === "sync") {
      const { syncReceipt } = first.value;
      if (!syncReceipt) throw Error("missing sync receipt");
      const approve = { ...request, action, syncReceipt, confirmed: true, args: [...args, "--confirmed"] } as const;
      expect((await runSharedCycle(approve, deps)).ok).toBeFalse();
      const next = await runSharedCycle({ ...request, action: "resume" }, deps);
      if (!next.ok || next.value.kind !== "orientation" || !next.value.syncReceipt) throw Error("missing fresh sync receipt");
      const current = { ...approve, syncReceipt: next.value.syncReceipt };
      data = [{ id: "second", status: "inProgress" }, { id: "first", status: "completed" }];
      expect((await runSharedCycle(approve, deps)).ok).toBeFalse();
      expect((await runSharedCycle({ ...current, args }, deps)).ok).toBeFalse();
      expect(actions).toEqual(["resume", "resume"]);
      const failure = await runSharedCycle(current, deps);
      expect(failure).toMatchObject({ ok: false, reason: expect.stringContaining("reconcile") });
      expect(JSON.stringify(failure)).not.toContain(cwd);
      expect(actions).toEqual(["resume", "resume", "sync resume first"]);
      return;
    }
    if (!first.value.orientation) throw Error("missing confirmation");
    const confirm = { ...request, action: "confirm", confirmed: true, orientation: first.value.orientation,
      args: [...args, "--confirmed"] } as const;
    expect((await runSharedCycle(confirm, deps)).ok).toBeFalse();
    data = [{ id: "second", status: "inProgress" }, { id: "first", status: "completed" }];
    expect((await runSharedCycle({ ...confirm, args }, deps)).ok).toBeFalse();
    expect((await runSharedCycle({ ...confirm, claudeRoot: codexRoot }, deps)).ok).toBeFalse();
    expect(actions).toEqual(["resume"]);
    const result = await runSharedCycle(confirm, deps);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("claim taken") });
    expect(JSON.stringify(result)).not.toContain(cwd);
    expect(actions).toEqual(["resume", "confirm"]);
  } finally { tree.cleanup(); }
});

test("no ordinary route, caller substitution, redirection or retry on lost entry response", async () => {
  const input = { ...common, action: "execute", cwd: "/fixture", args: ["execute alpha 1"], expectedOwn: legacyClaudeRef("own"),
    runtime: "claude", claudeRoot: "/claude", codexRoot: "/codex", revision: "fixture" } as const;
  let entered = 0;
  const deps: SharedCycleDeps = { runner: notARepoRunner, codex: unexpected, edit: unexpected, sync: unexpected,
    claude: async () => ({ ok: true, value: { kind: "ordinary", context: input.cwd } }),
    async enter() { entered++; throw Error(input.cwd); },
  };
  expect((await runSharedCycle(input, deps)).ok).toBeFalse();
  for (const change of [{ expectedOwn: legacyClaudeRef("peer") }, { cwd: "/moved" }, { revision: "other" }, {}]) {
    const result = await runSharedCycle(input, { ...deps, async claude(request) {
      if (request.kind !== "managed") throw Error("ordinary request");
      return { ok: true, value: { kind: "managed", request: { ...request.managed, runtime: "claude", cwd: input.cwd, ...change } } };
    } });
    expect(result.ok).toBeFalse();
    expect(JSON.stringify(result)).not.toContain(input.cwd);
  }
  expect(entered).toBe(1);
});
