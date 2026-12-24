import { afterEach, expect, test } from "bun:test";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { createTree, type Tree } from "./tree";

let tree: Tree | undefined;
afterEach(() => { tree?.cleanup(); tree = undefined; });

const TOOLS = "skills/spec/tools";

// A package in such a folder, asked in a process of its own: which hub it opens, and whether it would push to GitHub.
function asked(folder: string, git?: "folder" | "file", env = {}) {
  const at = tree ??= createTree("from-source-"), root = join(at.root, folder);
  for (const part of ["core", "hub"]) cpSync(join(import.meta.dir, "..", part), join(root, TOOLS, part), { recursive: true });
  if (git) at.write(join(folder, git === "file" ? ".git" : ".git/HEAD"), "");
  const script = `
    const { hubFolder } = await import("./hub/files.ts"), { refusedFromSource } = await import("./core/off-limits.ts");
    const github = { run: () => ({ code: 0, stdout: "origin\\thttps://github.com/acme/app (push)\\n", stderr: "" }) };
    console.log(JSON.stringify({ hub: hubFolder(), pushes: !refusedFromSource(["git", "push"], {}, github) }));`;
  const child = Bun.spawnSync([process.execPath, "-e", script], { cwd: join(root, TOOLS), env: { PATH: process.env.PATH, HOME: join(at.root, "home"), TMPDIR: join(at.root, "tmp"), ...env } });
  const { hub, pushes } = JSON.parse(child.stdout.toString()) as { hub: string; pushes: boolean };
  return { hub: hub.replace(at.root, ""), pushes };
}

test("an installed copy works on everybody's hub, in every folder an app keeps plugins in", () => {
  const real = { hub: "/home/.spec-driven", pushes: true };
  expect(asked("home/.claude/plugins/cache/market/spec-driven/9.9.9")).toEqual(real);
  expect(asked("home/.codex/plugins/cache/market/spec-driven/9.9.9", "folder")).toEqual(real);
  expect(asked("home/.claude/plugins/synced/spec-driven")).toEqual(real);
});

test("a source checkout has a hub of its own and pushes nothing, whichever hub it is pointed at", () => {
  for (const git of ["folder", "file"] as const) {
    const { hub, pushes } = asked(`work/${git}`, git);
    expect(hub).toStartWith("/tmp/");
    expect(hub).toEndWith(`/work/${git}`);
    expect(pushes).toBe(false);
  }
  expect(asked("work/pointed", "file", { SPEC_HUB: "/elsewhere" })).toEqual({ hub: "/elsewhere", pushes: false });
});

test("a command from a source checkout says that its hub is another one, for context where a skill sees it", () => {
  const at = tree = createTree("from-source-");
  at.spec("alpha", { "progress.md": "- [ ] Phase 1 — Start → `phases/phase-1.md`\n", "phases/phase-1.md": "- [ ] go\n" });
  const env = { PATH: process.env.PATH, HOME: join(at.root, "home"), TMPDIR: join(at.root, "tmp"), CLAUDE_CODE_SESSION_ID: "fixture-claude" };
  const type = (...command: string[]) => {
    const { stdout, stderr } = Bun.spawnSync([process.execPath, join(import.meta.dir, "../spec.ts"), ...command], { cwd: at.root, env });
    return [stdout.toString(), stderr.toString()] as const;
  };
  const line = "These tools run from a source checkout", [ready, beside] = type("ready", "alpha"), [pack] = type("context", "status", "alpha");
  expect(ready).toStartWith("Ready now: 1 Start");
  expect(beside).toStartWith(line);
  expect(pack).toStartWith(line);
});
