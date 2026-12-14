import { expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { RECORD_REF } from "../record/layout";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import type { WorkingCopy } from "./git-repo";
import { answer } from "./installed-claude-file-stream";
import { traceJoinedPushes } from "./installed-joined-recovery";

interface Receiver {
  copy: WorkingCopy;
  cwd: string;
  qa: string;
  home: string;
  bin: string;
  claude: string;
  version: string;
  env: Record<string, string>;
  session: string;
  branch: string;
  remote(...args: string[]): string;
}

export async function sdkFirstStart(host: Receiver) {
  const { copy, cwd, qa, home, bin, claude, version, env, session, branch, remote } = host;
  const tools = join(claude, "skills/spec/tools");
  const argv = [process.execPath, "--preload", join(tools, "tests/installed-claude-file.ts"), join(tools, "spec.ts"), "context", "-"];
  const actor = legacyClaudeRef(session);
  const dir = join(home, ".claude/projects/-peer");
  mkdirSync(dir, { recursive: true });
  const log = join(qa, "receiver-sends");
  traceJoinedPushes(bin, log, cwd, join(qa, "origin.git"));
  const sends = () => existsSync(log) ? readFileSync(log, "utf8").trimEnd().split("\n") : [];
  const sha = (ref: string) => remote("rev-parse", ref);
  const refs = () => remote("show-ref");
  const head = () => copy.git("rev-parse", "HEAD");
  const path = "docs/specs/alpha/in-flight/phase-2.md";
  const first = "docs/specs/alpha/in-flight/phase-1.md";
  const note = "Check Claude’s second phase.\n";
  const localNote = join(cwd, path);
  const claim = claimRef("alpha", "2");
  const mirror = claimFile(join(cwd, ".git/spec-board/claims"), "alpha", "2");
  const clear = () => {
    expect(existsSync(mirror)).toBeFalse();
    expect(remote("for-each-ref", claim)).toBe("");
    expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  };
  const main = sha("main");
  const feature = head();
  const syncFile = join(qa, "claude-sync.json");
  writeFileSync(join(qa, "claude-init.json"), JSON.stringify({ type: "system", subtype: "init", cwd, session_id: session,
    plugins: [{ name: "spec-driven", path: claude, source: "spec-driven@inline", version }] }));
  let parentUuid: string | null = null;
  function event<T extends object>(body: T) {
    const uuid = crypto.randomUUID();
    const row = { ...body, uuid, parentUuid, sessionId: session, cwd, isSidechain: false, entrypoint: "sdk-cli" };
    appendFileSync(join(dir, session + ".jsonl"), JSON.stringify(row) + "\n");
    parentUuid = uuid;
    return { ...body, uuid, session_id: session };
  }
  function user(content: string) {
    const message = { role: "user", content };
    event({ type: "user", message, turnOrigin: "sdk", rowSource: "local", promptSource: "sdk" });
    return { type: "user", message };
  }
  const final = (text: string) => event({ type: "assistant", message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text }] } });
  async function step(action: "sync" | "start" | "file-note" | "handoff") {
    const text = (action === "sync" || action === "start" ? "resume" : "handoff") + " alpha 2";
    const request = user(text);
    const tool = event({ type: "assistant", message: { role: "assistant", content: [
      { type: "tool_use", name: "Bash", id: crypto.randomUUID(), input: { command: argv.join(" ") } },
    ] } });
    const before = refs();
    const count = sends().length;
    const initial = head();
    async function invoke(stage: string, denied = false, mode: string = action) {
      const child = Bun.spawn(argv, { cwd, stdin: Buffer.from(text), stdout: "pipe", stderr: "pipe", timeout: 160_000,
        env: { ...env, PROOF_ACTION: mode, PROOF_STEP: stage } });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, action + " " + stage + " " + err + out).toBe(denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return {};
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    if (action === "sync") {
      await invoke("preview", true, "resume");
      await invoke("preview", true, "start");
    }
    if (action === "start") {
      const saved = readFileSync(syncFile);
      writeFileSync(syncFile, "{}");
      await invoke("preview", true);
      writeFileSync(syncFile, saved);
    }
    const prompt = await invoke("preview");
    if (typeof prompt.question !== "string") throw Error("missing SDK question");
    expect(prompt.question).toContain(answer[action]);
    expect(prompt.question).toContain(initial);
    if (action === "sync" || action === "start") {
      expect(prompt.question).toContain(main);
      expect(prompt.question).toContain("First start");
      expect(prompt.question).not.toContain("Yes, resume");
    } else expect(prompt.question).toContain(JSON.stringify(note));
    if (action !== "handoff") expect(existsSync(localNote)).toBeFalse();
    const assistant = final(prompt.question);
    const result = { type: "result", session_id: session, result: prompt.question, is_error: false };
    const reply = user(answer[action]);
    const grant = { action, approved: true, head: initial, request, tool, assistant, result, reply };
    const file = join(qa, "claude-" + action + ".json");
    writeFileSync(file, JSON.stringify({ ...grant, action: action === "sync" ? "start" : "sync" }));
    await invoke("confirm", true);
    if (action !== "handoff") expect(existsSync(localNote)).toBeFalse();
    expect(refs()).toBe(before);
    expect(sends()).toHaveLength(count);
    expect(head()).toBe(initial);
    writeFileSync(file, JSON.stringify(grant));
    const done = await invoke("confirm");
    final(String(done.kind));
    return done;
  }
  const linked = await step("sync");
  expect(linked).toMatchObject({ kind: "reorient", head: head() });
  expect(head()).toBe(sha(branch));
  expect(remote("show", "-s", "--format=%P", branch)).toBe(feature + " " + main);
  expect(sha(branch + "^{tree}")).toBe(sha(feature + "^{tree}"));
  expect(sends()).toHaveLength(3);
  expect(sends()[1]).toContain("--force-with-lease=refs/heads/" + branch + ":" + feature);
  const lease = sends()[0]!.split(" ").at(-1)!.split(":")[0]!;
  expect(JSON.parse(remote("log", "-1", "--format=%B", lease))).toMatchObject({ ref: actor, phase: "2", workspace: cwd });
  expect(sends()[2]).toContain("--force-with-lease=" + claim + ":" + lease);
  clear();
  expect((await step("start")).kind).toBe("working");
  const held = sha(claim);
  expect(held).not.toBe(lease);
  expect(JSON.parse(readFileSync(mirror, "utf8"))).toMatchObject({ ref: actor, originClaimSha: held });
  expect(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(actor))).ref).toEqual(actor);
  copy.write("src/two.ts", "export const second = true;\n");
  copy.commitAll("Claude phase two work");
  writeFileSync(join(qa, "claude-note.md"), note);
  expect((await step("file-note")).kind).toBe("note-saved");
  expect(readFileSync(localNote, "utf8")).toBe(note);
  expect(copy.git("status", "--porcelain")).toBe("?? " + path);
  expect(copy.git("ls-files", "--stage", "--", path)).toBe("");
  expect(sha(claim)).toBe(held);
  copy.git("add", "--", path);
  copy.git("commit", "-qm", "first phase two note", "--only", "--", path);
  expect(copy.git("diff", "--name-only", "HEAD^", "HEAD")).toBe(path);
  expect(await step("handoff")).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
  clear();
  expect(sha(branch)).toBe(head());
  expect(sha("main^1")).toBe(main);
  expect(remote("diff", "--name-only", main, "main")).toBe(path);
  expect(sha("main:" + first)).toBe(sha(main + ":" + first));
  expect(remote("show", "main:" + path)).toBe(note.trim());
  expect(sha(branch + ":" + path)).toBe(sha("main:" + path));
  expect(remote("ls-tree", "main", "--", "src/")).toBe("");
  expect(sends().at(-2)).toContain("--force-with-lease=" + claim + ":" + held);
}
