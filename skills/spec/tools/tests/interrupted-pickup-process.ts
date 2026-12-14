import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { isRecord } from "../core/frontmatter";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import type { runManagedInvocation } from "../runtime/codex/managed-invocation";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { codexPort } from "./cross-host-trial-ports";
import type { TestRepo } from "./git-repo";
import { installed } from "./interrupted-pickup";
import { fixture } from "./managed-entry";

export async function interruptedProcess(repo: TestRepo, runner: Runner, stop: "before" | "after") {
  const { target: { branch } } = fixture(repo, "main");
  const copy = repo.clone("sender");
  copy.git("switch", "-q", "--track", "origin/" + branch);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const ref = claimRef("alpha", "1");
  await installed(copy, runner, async host => {
    const { cwd, bin, home, replies, sessionId: id } = host;
    const ps = Bun.which("ps");
    if (!ps) throw Error("missing process reader");
    writeFileSync(join(bin, "ps"), '#!/bin/sh\nexec "' + ps + '" "$@"\n');
    const owner = codexPort(host, id);
    await owner.orient(false);
    await owner.confirm(false);
    const mirror = join(cwd, claimPath);
    const claim = remote("rev-parse", ref);
    const record = remote("rev-parse", RECORD_REF);
    const pending = readFileSync(mirror, "utf8");
    const initial = remote("show-ref");
    copy.write("src/alpha.ts", "completed work\n");
    copy.commitAll("work");
    const note = "Continue after a lost worker.\n";
    await owner.write(note);
    copy.commitAll("note");
    const entry = join(host.codexRoot, "skills/spec/tools/tests/interrupted-pickup-child.ts");
    const state = join(cwd, ".git/spec-board");
    const lease = join(state, "workspace.lock");
    const log = join(home, "sends");
    const sent = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
    let pid = 0;
    async function invoke(mode: "before" | "after" | "recover" | "proposal", actor = id) {
      const child = Bun.spawn([process.execPath, entry, mode, log], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 150000, env: {
          HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: actor,
          GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
          GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
          GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        },
      });
      const [out, errors, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      if (mode === "before" || mode === "after") {
        expect(status, out + errors).toBe(86);
        pid = child.pid;
        return;
      }
      expect(status, out + errors).toBe(0);
      const result: Awaited<ReturnType<typeof runManagedInvocation>> = JSON.parse(out);
      return result;
    }
    const preview = await invoke("proposal");
    if (!preview?.ok || preview.value.kind !== "publication") throw Error("missing approval");
    const response = replies["thread/read"];
    if (!isRecord(response) || !isRecord(response.thread) || !Array.isArray(response.thread.turns)) throw Error("missing thread");
    const turns = response.thread.turns;
    const last = turns.at(-1);
    if (!isRecord(last) || !Array.isArray(last.items)) throw Error("missing handoff turn");
    last.items.push({ id: "question", type: "agentMessage", phase: "final_answer", text: preview.value.question });
    last.status = "completed";
    const answer = { type: "text", text: "Yes, publish and hand off" };
    turns.push({ id: "approval", status: "inProgress", items: [{ type: "userMessage", id: "approved", content: [answer] }] });
    await invoke(stop);
    const lock = readFileSync(lease, "utf8");
    expect(lock).toStartWith("publish-" + pid + "-");
    const after = remote("show-ref");
    const count = stop === "before" ? 0 : 1;
    const preserved = () => {
      expect(remote("show-ref")).toBe(after);
      expect(remote("rev-parse", ref)).toBe(claim);
      expect(remote("rev-parse", RECORD_REF)).toBe(record);
      expect(readFileSync(mirror, "utf8")).toBe(pending);
      expect(readFileSync(lease, "utf8")).toBe(lock);
      expect(sent()).toHaveLength(count);
    };
    preserved();
    if (stop === "before") {
      expect(after).toBe(initial);
      expect(await invoke("recover")).toMatchObject({ ok: false, status: "reconcile", reason: expect.stringContaining("original tips") });
      preserved();
      return;
    }
    expect(remote("rev-parse", branch)).toBe(copy.git("rev-parse", "HEAD"));
    expect(remote("show", "main:docs/specs/alpha/in-flight/phase-1.md")).toBe(note.trim());
    expect((await invoke("recover", "replacement"))?.ok).toBeFalse();
    answer.text = "Wait";
    expect((await invoke("recover"))?.ok).toBeFalse();
    answer.text = "Yes, publish and hand off";
    const dir = join(state, "handoff-intents");
    const saved = join(dir, readdirSync(dir)[0]!);
    const text = readFileSync(saved, "utf8");
    writeFileSync(saved, text.replace("Continue after", "Changed after"));
    expect((await invoke("recover"))?.ok).toBeFalse();
    writeFileSync(saved, text);
    preserved();
    const contenders = await Promise.all([invoke("recover"), invoke("recover")]);
    const recovered = contenders.find(result => result?.ok);
    if (!recovered?.ok) throw Error(JSON.stringify(contenders));
    expect(contenders.filter(result => result?.ok)).toHaveLength(1);
    expect(recovered.value.kind).toBe("closed");
    expect(existsSync(lease)).toBeFalse();
    expect(existsSync(mirror)).toBeFalse();
    expect(remote("for-each-ref", ref)).toBe("");
    expect(remote("diff", "--name-status", record, RECORD_REF)).toBe("D\t" + sessionDocPath({ source: LOCAL_CODEX, id }));
    expect(sent().filter(row => row.includes("--atomic"))).toHaveLength(1);
    expect(sent()).toHaveLength(3);
    expect((await invoke("recover"))?.ok).toBeFalse();
    expect(sent()).toHaveLength(3);
  });
}
