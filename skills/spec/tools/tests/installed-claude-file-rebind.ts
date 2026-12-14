import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installer } from "./installed-file-proof-cases";

interface Recovery {
  cwd: string;
  bin: string;
  installerHome: string;
  version: string;
  root: string;
  claudeHome: string;
  claude: string;
  codex: string;
  revision: string;
  path: string;
  refs(): string;
  sends(): string[];
  codexTurn(id: string, text: string, current: string): { id: string; status: string; items: unknown[] }[];
  invoke(argv: string[], vars: Record<string, string>, stdin?: string, denied?: boolean): Promise<Record<string, unknown>>;
}

export async function recoverAfterBoth(host: Recovery) {
  const { cwd, bin, installerHome, version, root, claudeHome, revision } = host;
  const git = join(cwd, ".git");
  const state = join(git, "spec-board");
  const floor = join(state, "writer-floor.json");
  const archive = join(git, "spec-driven-handoff-history");
  const names = readdirSync(state, { recursive: true, encoding: "utf8" }).filter(name => /^(entry-|release-|handoff-intents\/)/.test(name));
  const saved = names.map(name => ({ name, text: readFileSync(join(state, name), "utf8") }));
  expect(saved.filter(file => file.name.startsWith("handoff-intents/"))).toHaveLength(2);
  expect(saved.filter(file => file.name.startsWith("release-"))).toHaveLength(2);
  const receipts = () => saved.map(({ name }) => ({ name, text: readFileSync(join(state, name), "utf8") }));
  const retained = () => readdirSync(git).filter(name => /^spec-driven-(peer-|handoff-retry-)/.test(name))
    .sort().map(name => [name, readFileSync(join(git, name), "utf8")]);
  const extra = retained();
  const before = host.refs();
  const sends = host.sends();
  const note = readFileSync(join(cwd, host.path), "utf8");
  expect(note).toBe("Continue Claude's main work.\nCodex confirmed the continuation.\n");
  const codex = join(installerHome, "replacement");
  const claude = join(claudeHome, "replacement");
  renameSync(host.codex, codex);
  renameSync(host.claude, claude);
  const cli = join(bin, "claude");
  writeFileSync(cli, readFileSync(cli, "utf8").replace(host.claude, claude));
  const socket = join(root, "m.sock");
  const catalog = installer(socket, installerHome, cwd, codex, version);
  try {
    const script = join(codex, "skills/spec/tools/tests/installed-file-proof.ts");
    const setup = [script, installerHome, socket, claudeHome, revision, root];
    for (const action of ["rebind", "rollback"]) {
      const id = crypto.randomUUID();
      const turns = host.codexTurn(id, action + " writers", codex);
      const call = (reply = false, denied = false) => host.invoke([...setup, ...(reply ? ["reply"] : []), action, "writers"],
        { CODEX_THREAD_ID: id }, undefined, denied);
      const previous = readFileSync(floor, "utf8");
      async function refuse(reply = false) {
        const keep = receipts();
        await call(reply, true);
        expect(readFileSync(floor, "utf8")).toBe(previous);
        expect(receipts()).toEqual(keep);
        expect(existsSync(archive)).toBeFalse();
        expect(host.refs()).toBe(before);
        expect(host.sends()).toEqual(sends);
      }
      if (action === "rebind") {
        const extra = join(state, "entry-unknown");
        writeFileSync(extra, "unresolved");
        await refuse();
        expect(readFileSync(extra, "utf8")).toBe("unresolved");
        unlinkSync(extra);
        const ready = saved.find(item => item.name.endsWith(".claude-ready"))!;
        const file = join(state, ready.name);
        renameSync(file, join(root, "omitted"));
        await call(false, true);
        expect(readFileSync(floor, "utf8")).toBe(previous);
        renameSync(join(root, "omitted"), file);
        expect(receipts()).toEqual(saved);
        const pin = saved.find(item => item.name.endsWith(".claude-note"))!;
        writeFileSync(join(state, pin.name), JSON.stringify({ ...JSON.parse(pin.text), digest: "a".repeat(64) }));
        await refuse();
        writeFileSync(join(state, pin.name), pin.text);
      }
      const question = await call();
      const reply = action === "rebind" ? "Yes, rebind" : "Yes, roll back";
      expect(question.finalAnswer).toContain(reply);
      expect(readFileSync(floor, "utf8")).toBe(previous);
      turns[0]!.status = "completed";
      turns[0]!.items.push({ type: "agentMessage", phase: "final_answer", id: "ask", text: question.finalAnswer });
      turns.push({ id: "reply", status: "inProgress", items: [{ type: "userMessage", id: "approve", content: [{ type: "text", text: reply }] }] });
      if (action === "rebind") {
        expect(question.finalAnswer).toContain("archived locally");
        const pin = saved.find(item => item.name.endsWith(".handoff") && item.text.includes('"claude"'))!;
        const marker = JSON.parse(pin.text);
        writeFileSync(join(state, pin.name), JSON.stringify({ ...marker, claude: { ...marker.claude, digest: "b".repeat(64) } }));
        await refuse(true);
        writeFileSync(join(state, pin.name), pin.text);
      }
      expect(await call(true)).toMatchObject({ kind: "writers", action, state: action === "rebind" ? "paired" : "claude-only" });
      expect(host.refs()).toBe(before);
      expect(host.sends()).toEqual(sends);
      expect(retained()).toEqual(extra);
      expect(readFileSync(join(cwd, host.path), "utf8")).toBe(note);
      if (action === "rebind") {
        const next = readFileSync(floor, "utf8");
        expect(next).toContain(codex);
        expect(next).toContain(claude);
        expect(JSON.parse(next).generation).not.toBe(JSON.parse(previous).generation);
      } else expect(existsSync(floor)).toBeFalse();
      const files = readdirSync(archive);
      expect(files).toHaveLength(1);
      const text = readFileSync(join(archive, files[0]!), "utf8");
      expect(files[0]).toBe(Bun.CryptoHasher.hash("sha256", text, "hex") + ".json");
      expect(JSON.parse(text).receipts).toEqual(expect.arrayContaining(saved));
      expect(JSON.parse(text).receipts).toHaveLength(saved.length);
      for (const { name } of saved) expect(existsSync(join(state, name))).toBeFalse();
    }
  } finally { catalog.stop(); }
}
