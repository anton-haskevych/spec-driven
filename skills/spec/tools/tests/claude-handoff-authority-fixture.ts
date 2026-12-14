import { appendFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { phaseDocPath } from "../plan/kinds";
import { claudeHandoffAuthority, claudeHandoffPreview } from "../runtime/claude/handoff-authority";
import type { ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import type { ClaudeHandoffAuthority } from "../runtime/claude/paired-handoff";
import { claudePickupAuthority } from "../runtime/claude/pickup-authority";
import { legacyClaudeRef } from "../sessions/own";
import { claimDocument } from "./runtime-claim-factories";
import type { Tree } from "./tree";

type Scope = Parameters<ClaudeHandoffAuthority["authorize"]>[0];
const signal = new AbortController().signal;
const pack = "<spec-pack>Stage A for checkout phase 4</spec-pack>";
const hash = (s: string) => Bun.CryptoHasher.hash("sha256", s, "hex");
const read: ClaudeHandoffAuthority["read"] = async () => ({ ok: false, reason: "fixture selection unavailable" });

function unwrap<T>(result: Result<T>) {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export function nativeTurns(file: string, cwd: string, sessionId: string) {
  let parentUuid: string | null = null;
  let index = 0;
  function row() {
    const uuid = crypto.randomUUID();
    const base = { uuid, parentUuid, isSidechain: false, cwd, sessionId, entrypoint: "cli", userType: "external" };
    parentUuid = uuid;
    return base;
  }
  const write = (value: object) => appendFileSync(file, JSON.stringify(value) + "\n");
  return {
    user(content: string, extra: object = {}) {
      const promptId = crypto.randomUUID();
      const base = row();
      index++;
      write({ ...base, type: "user", promptId, turnPromptId: promptId, turnOrigin: "human", promptSource: "typed",
        turnPosition: { promptIndex: index, turnIndex: index }, message: { role: "user", content }, ...extra });
      return base.uuid;
    },
    final(text: string, stop_reason = "end_turn", extra: object = {}) {
      write({ ...row(), type: "assistant", message: { role: "assistant", stop_reason, content: [{ type: "text", text }] }, ...extra });
      write({ ...row(), type: "system", subtype: "turn_duration" });
    },
    tool() {
      write({ ...row(), type: "assistant", message: { role: "assistant", stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "tool-1", name: "Bash", input: {} }] } });
    },
    agents(inputs: readonly { description: string; prompt: string; run_in_background: false }[]) {
      const content = inputs.map(input => ({ type: "tool_use", id: crypto.randomUUID(), name: "Agent", input }));
      write({ ...row(), type: "assistant", message: { role: "assistant", id: crypto.randomUUID(), stop_reason: "tool_use", content } });
      return content.map(({ id }) => (text: string, agentId = crypto.randomUUID()) => {
        const report = [{ type: "text", text }];
        write({ ...row(), type: "user", toolUseResult: { status: "completed", agentId, content: report },
          message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: report }] } });
      });
    },
  };
}

export async function handoffFixture(tree: Tree, plan: "files" | "joined", docs: "branch" | "main" = "main") {
  const home = realpathSync(tree.root);
  const cwd = join(home, "work");
  tree.write("work/.git/HEAD", "fixture");
  const own = legacyClaudeRef(crypto.randomUUID());
  const file = tree.write("projects/-work/" + own.id + ".jsonl", "");
  const turns = nativeTurns(file, cwd, own.id);
  const spec = "checkout", phase = "4", branch = "feat/checkout", originKey = hash("origin");
  const generation = crypto.randomUUID(), selectionId = crypto.randomUUID();
  const holder = { host: "local", user: "fixture" };
  const revision = "sha256:" + hash("package");
  const assetsAtEntry = { root: "/claude", version: "2.85.0", revision };
  const caller = { kind: "claude-entry", selectionId: crypto.randomUUID(), ref: own, pid: 42, procStart: "start",
    cwd, common: join(cwd, ".git"), gitDir: join(cwd, ".git"), scope: "user", assetsAtEntry } as const;
  const confirmation = { own, cwd, holder, originKey, plan, spec, phase, branch, defaultBranch: "main", docs,
    head: "a".repeat(40), main: "b".repeat(40), recordHead: plan === "files" ? null : "c".repeat(40) };
  const resume: Parameters<ClaudePickupAuthority["read"]>[0] = {
    action: "resume", request: "resume checkout phase 4\n", generation, receipt: caller, confirmation, packDigest: hash(pack),
    codex: { ...assetsAtEntry, root: "/codex", id: "spec-driven@spec-driven-marketplace", enabled: true },
  };
  const reader = claudePickupAuthority(home);
  turns.user(resume.request.trim());
  unwrap(await reader.read(resume, signal));
  turns.final(unwrap(reader.stageA(pack)));
  turns.user("Yes, resume");
  const pickup = unwrap(await claudePickupAuthority(home).read({ ...resume, action: "confirm",
    receipt: { ...caller, selectionId: crypto.randomUUID() } }, signal));
  if (pickup.kind !== "confirmed-resume") throw Error("missing confirmed pickup");
  turns.final("Ready to work.");
  const base = "d".repeat(40);
  const registration = docs === "branch" ? { kind: "skipped", reason: "branch" } as const : { kind: "registered", sha: base } as const;
  const receipt = { schema: 1, nonce: crypto.randomUUID(), binding: hash("entry"), claim: hash("claim"), pickup: hash("pickup"), registration } as const;
  const stageB = { pickup, receipt, orientation: hash("orientation") };
  const request = "handoff checkout phase 4\n";
  const head = "e".repeat(40), tip = "f".repeat(40);
  const note = "Finished checkout.\nVerify the tests.\n";
  const common = { caller, request, head, selectionId, generation, receipt, confirmation, orientation: stageB.orientation, note };
  const path = "docs/specs/checkout/in-flight/phase-4.md";
  const commits = [{ sha: head, files: ["src/checkout.ts"] }];
  const destination = { branch, originKey, docs: docs === "main" ? "main" : branch, release: true, endRegistration: docs === "main" } as const;
  const local = { ...common, action: "file-note", path } satisfies Scope;
  function publish(noteTurn: string) {
    return { ...common, action: "handoff", path, noteTurn, head: tip, destination,
      history: { board: docs === "main" ? base : null, main: confirmation.main, commits: [...commits, { sha: tip, files: [path] }] } } satisfies Scope;
  }
  function joined(action: "publish" | "reconcile") {
    const claim = claimDocument({ ref: own, workspace: cwd, spec, phase, branch });
    const expected = { originKey, local: claim, remote: { holder, document: structuredClone(claim), sha: "1".repeat(40) } };
    const operation = { action: "note" as const, spec, phase, generation, note, expected, phaseVersion: "2".repeat(40) };
    const recovery = { mode: "reconcile" as const, n: 1, attempt: { commit: tip, nonce: crypto.randomUUID() }, head, base };
    const board = { own, cwd, holder, revision, operation, selectionId, runtime: "claude", common: caller.common,
      claudeRoot: "/claude", codexRoot: "/codex", executionPath: "/claude", ...(action === "reconcile" && { recovery }) } as const;
    return { ...common, action, path: phaseDocPath(spec, phase), board, destination: { ...destination, endRegistration: true },
      history: { board: action === "publish" ? base : tip, main: confirmation.main, commits } } satisfies Scope;
  }
  async function preview(scope: Scope) {
    const pending = claudeHandoffPreview(read, stageB, home);
    const proposal = { ...scope, caller: { ...caller, selectionId: crypto.randomUUID() } };
    if ((await pending.authorize(proposal, signal)).ok) throw Error("preview granted approval");
    return pending.question();
  }
  async function ask(scope: Scope) {
    turns.user(scope.request.trim());
    return unwrap(await preview(scope));
  }
  function answer(text: string, extra?: object) {
    const turn = turns.user(text, extra);
    let approved = true;
    const independent: ClaudeHandoffAuthority = { read, async authorize(scope) {
      return { ok: true, value: { scope, turn, stageB: structuredClone(stageB), approved, unanswered: false } };
    } };
    const authority = claudeHandoffAuthority(independent, home);
    return { turn, independent, revoke() { approved = false; },
      verify: (scope: Scope, cancel = signal) => authority.authorize(scope, cancel) };
  }
  return { home, file, turns, stageB, local, publish, joined, preview, ask, answer };
}
