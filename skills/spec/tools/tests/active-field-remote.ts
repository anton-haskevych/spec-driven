import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { prepareActiveClaudeField, confirmActiveClaudeField } from "../runtime/claude/active-field";
import { fieldAnswer, fieldText, type FieldRequest } from "../runtime/codex/field-request-target";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import { fieldHostFixture } from "./field-request-fixture";
import type { TestRepo } from "./git-repo";

type Mode = "standalone" | "registered" | "offline" | "lost";
type Host = Parameters<Parameters<typeof fieldHostFixture>[2]>[1];
type Result = Awaited<ReturnType<typeof prepareActiveClaudeField | typeof confirmActiveClaudeField>>;
const spec = "alpha";
const fields = {
  standalone: { spec, key: "owner", value: "Alex" },
  registered: { spec, key: "focus", value: "must", focus: "add" },
  offline: { spec, key: "ship", value: "auto" },
  lost: { spec, key: "status", value: "paused" },
} as const;

function caller({ cwd, home, bin, session, sessionPath, replies }: Host) {
  replies["thread/loaded/list"] = { data: [], nextCursor: null };
  const id = crypto.randomUUID();
  const own = legacyClaudeRef(id);
  const live = JSON.stringify({ ...session, sessionId: id, status: "busy" });
  const restore = () => writeFileSync(sessionPath, live);
  restore();
  const dir = join(home, ".claude/projects/fixture");
  mkdirSync(dir, { recursive: true });
  const turns = nativeTurns(join(dir, id + ".jsonl"), cwd, id);
  return { restore, own, preview: fieldPreview({ cwd, home, bin }, turns), turns };
}

export function fieldPreview({ cwd, home, bin }: Pick<Host, "cwd" | "home" | "bin">, turns: ReturnType<typeof nativeTurns>) {
  const tools = join(home, "claude-package/skills/spec/tools");
  const invoke = async (request: FieldRequest, step: string, turn = "") => {
    const child = Bun.spawn([process.execPath, "--preload", join(tools, "tests/active-field-child.ts"), join(tools, "spec.ts"), "context", "-"], {
      cwd, stdin: Buffer.from(fieldText(request) + "\n"), stdout: "pipe", stderr: "pipe", timeout: 60_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        FIXTURE_STEP: step, FIXTURE_TURN: turn, FIXTURE_REQUEST: JSON.stringify(request),
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, errors + out).toBe(0);
    expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
    const result: Result = JSON.parse(out);
    return result;
  };
  const preview = async (request: FieldRequest, modified = false) => {
    const command = fieldText(request);
    turns.user(command);
    const draft = await invoke(request, "preview");
    if (!draft.ok || typeof draft.value !== "string") throw Error(draft.ok ? "missing question" : draft.reason);
    expect(draft.value).toContain("using Claude");
    const answer = fieldAnswer(command);
    expect(draft.value).toContain(answer);
    turns.final(draft.value + (modified ? " changed" : ""));
    const turn = turns.user(answer);
    return { question: draft.value, confirm: (step = "confirm", id = turn) => invoke(request, step, id) };
  };
  return preview;
}

export async function activeFieldChecks(repo: TestRepo, runner: Runner, mode: Mode) {
  return fieldHostFixture(repo, runner, async (f, host) => {
    const { own, turns, preview, restore } = caller(host);
    const session = sessionDocPath(own);
    const intent = fields[mode];
    const request = { action: "field", intent } as const;
    const sends = () => existsSync(f.count) ? readFileSync(f.count, "utf8").trim().split("\n").length : 0;
    if (mode === "registered") await f.register(own);
    const before = f.tip();
    if (mode === "standalone") {
      expect((await (await preview(request, true)).confirm()).ok).toBeFalse();
      turns.final("Preview changed.");
      const withdrawn = await preview(request);
      expect((await withdrawn.confirm("withdraw")).ok).toBeFalse();
      expect((await withdrawn.confirm()).ok).toBeFalse();
      turns.final("Approval withdrawn.");
    }
    const draft = await preview(request);
    expect(draft.question).toContain(intent.value);
    expect(draft.question).toContain(before);
    if (mode === "registered") {
      for (const step of ["decline", "mutate", "replace"]) {
        expect((await draft.confirm(step)).ok).toBeFalse();
        restore();
      }
      expect((await draft.confirm("confirm", crypto.randomUUID())).ok).toBeFalse();
    }
    expect(f.tip()).toBe(before);
    expect(sends()).toBe(0);
    if (mode === "offline" || mode === "lost") f.set(mode);
    const result = await draft.confirm();
    if (!result.ok) throw Error(result.reason);
    if (mode === "offline" || mode === "lost") {
      expect(result).toMatchObject({ value: { kind: "queued", pending: 1 }, attemptedBy: { ref: own } });
      const [pending] = f.queue();
      if (!pending?.attempt) throw Error("missing pending attempt");
      expect(pending).toMatchObject({ actor: { ref: own }, session: own.id, args: { ...intent, expected: mode === "lost" ? "active" : null } });
      expect(f.tip()).toBe(mode === "offline" ? before : pending.attempt.commit);
      expect((await draft.confirm()).ok).toBeFalse();
      turns.final("The field needs verification.");
      const sync = { action: "sync" } as const;
      let retry = await preview(sync);
      if (mode === "offline") {
        const moved = await f.advance();
        expect((await retry.confirm()).ok).toBeFalse();
        expect(f.queue()).toEqual([pending]);
        turns.final("The board changed.");
        retry = await preview(sync);
        expect(retry.question).toContain(moved);
      } else expect(retry.question).toContain("already landed");
      expect((await retry.confirm("decline")).ok).toBeFalse();
      expect(sends()).toBe(1);
      expect(f.queue()).toEqual([pending]);
      const synced = await retry.confirm();
      if (!synced.ok) throw Error(synced.reason);
      expect(synced).toMatchObject({ value: { kind: "synced", pending: 0 }, attemptedBy: { ref: own } });
      if (mode === "lost") expect(synced).toMatchObject({ ended: f.tip() });
      else expect(f.read().doc(f.path)).toMatchObject({ status: "paused" });
      expect((await retry.confirm()).ok).toBeFalse();
    } else {
      expect(result).toMatchObject({ value: { kind: "landed" }, attemptedBy: { ref: own } });
      if (mode === "registered") expect(result).not.toHaveProperty("ended");
      else expect(result).toMatchObject({ ended: f.tip() });
      expect((await draft.confirm()).ok).toBeFalse();
    }
    expect(f.queue()).toBeEmpty();
    expect(sends()).toBe(mode === "registered" ? 1 : 2);
    const latest = f.read();
    expect(latest.doc(f.path)).toMatchObject({ [intent.key]: intent.value });
    if (mode === "registered") expect(latest.doc(session)).toMatchObject({ ref: own, mode: "execute", spec });
    else expect(latest.version(session)).toBeUndefined();
  });
}
