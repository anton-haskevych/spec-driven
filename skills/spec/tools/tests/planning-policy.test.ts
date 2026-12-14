import { expect, test } from "bun:test";
import { join } from "node:path";
import { run } from "../spec";
import { createTree } from "./tree";
import { contextPack } from "../commands/context";
import { contextDeps } from "./context-fixture";
import { dir, research, stub } from "./planning-fixture";
import { pilotAllows, pilotCommandRefusal, type LocalPilot } from "../runtime/workflow-capabilities";

const slug = "cart-totals";
const modes = ["idea", "prep", "create"] as const;

test("the packaged entry refuses planning before discovery, including aliases and command tails", () => {
  const root = join(import.meta.dir, "../../../..");
  const entry = join(root, "skills/spec/tools/codex.ts");
  for (const mode of modes) {
    const extra = mode === "idea" ? ["--idea-slug", slug] : mode === "create" ? ["--from-prep", "own"] : [];
    const alias = join(root, "skills/spec-" + mode, "SKILL.md");
    for (const args of [["--request", mode + " " + slug], ["--skill", alias, "--request", slug, ...extra, "--", "doctor", slug]]) {
      const child = Bun.spawnSync([process.execPath, entry, "--legacy-project", root, "--revision", "fixture", ...args]);
      expect(child.exitCode).toBe(1);
      expect(child.stdout.toString()).toContain("local planning disabled pending installed acceptance");
    }
  }
});

test.each([...modes])("%s gets its own local orientation and never another mode or a phase mutation", async (mode) => {
  const workflow: LocalPilot = { kind: "local-pilot", mode, spec: slug };
  for (const granted of ["planning", "commit"]) expect(pilotAllows(workflow, granted)).toBe(true);
  for (const denied of ["progress", "implement", "review", "hooks", "launch", "publication"]) {
    expect(pilotAllows(workflow, denied)).toBe(false);
  }
  for (const command of [["context", mode, slug], ["settings"], ["list", "table", "total"],
    ["lessons", "recall", "src/price.ts"], ["graph", "files", "src/price.ts"], ["doctor", slug]]) {
    expect(pilotCommandRefusal(command, workflow), command.join(" ")).toBeUndefined();
  }
  const context = { run() { throw Error("unexpected context"); } };
  for (const command of [["context", mode, "another"], ["context", mode, slug, "1"], ["context", "resume", slug],
    ["context", mode === "prep" ? "create" : "prep", slug], ["phase", "tick", slug, "1", "#1"], ["lessons", "add", "file", slug],
    ["doctor", "other"], ["list"], ["list", "table", "--local"], ["graph", "files"], ["session", "register", mode, slug],
    ["sync-main"], ["close-check", slug], ["plan", "apply", slug], ["join", slug], ["push"], ["card", "add", "title"],
    ["launch", "review", slug], ["record"], ["board"], ["claim"], ["trees"]]) {
    expect(await run(command, "/missing", { context, workflow }), command.join(" ")).toContain("local-pilot");
  }
});

test("idea tools check the bound file on capture, close and drop with no board dependency", async () => {
  const tree = createTree();
  try {
    const workflow = { kind: "local-pilot", mode: "idea", spec: slug } as const;
    const check = () => run(["doctor", slug], tree.root, { workflow });
    const open = "docs/specs/_backlog/" + slug + ".md";
    const closed = "docs/specs/_backlog/_closed/" + slug + ".md";
    const note = (resolution = "") => `---\ntitle: My discounts\n${resolution}---\nMy exact request.\n`;
    expect(await check()).not.toContain("clean");
    tree.write(closed, note());
    expect(await check()).toContain("closed item has no resolution");
    for (const resolution of ["fixed in a3f9c21", "dropped — duplicate"]) {
      tree.write(closed, note("resolution: " + resolution + "\n"));
      expect(await check()).toContain("clean (1 idea)");
      expect(await run(["list", "table", "discounts"], tree.root, { workflow })).not.toContain("My discounts");
    }
    tree.write(open, note());
    expect(await check()).not.toContain("clean");
  } finally { tree.cleanup(); }
});

test("prep uses existing project rules and playbooks without changing Claude's no-pack routing", async () => {
  const tree = createTree();
  try {
    tree.write("AGENTS.md", "Root rules");
    tree.write("docs/specs/_playbook/pricing.md", "---\nmatch: { area: [shop] }\n---\nCheck every currency.\n");
    tree.spec(slug, { "CLAUDE.md": "---\nstatus: prep\narea: [shop]\n---\n" });
    const request = { mode: "prep", name: slug };
    const deps = contextDeps({ workflow: { kind: "local-pilot", mode: "prep", spec: slug } });
    const pack = await contextPack(tree.root, request, deps);
    expect(pack).toContain("AGENTS.md");
    expect(pack).toContain("Check every currency.");
    expect(await contextPack(tree.root, request, contextDeps())).toBe("");
    expect(await contextPack(tree.root, { ...request, mode: "create" }, deps)).toBe("");
  } finally { tree.cleanup(); }
});

test("a planning slug is one local path component", () => {
  for (const spec of ["", "..", ".", "nested/deeper", "_backlog", "alpha beta", "-flag", "alpha\\other"]) {
    expect(pilotCommandRefusal(["context", "prep", spec], { kind: "local-pilot", mode: "prep", spec })).toContain("slug");
  }
});

test("resumed prep keeps the approval stop and directs the next wave using nonempty findings", async () => {
  const tree = createTree();
  try {
    const deps = contextDeps({ workflow: { kind: "local-pilot", mode: "prep", spec: slug } });
    const resume = () => contextPack(tree.root, { mode: "prep", name: slug }, deps);
    stub(tree);
    tree.write(dir + "/research/wave-0.md", "---\nlens: inherited\nwave: 0\n---\nEarlier findings\n");
    expect(await resume()).toContain("continue implementation recon");
    research(tree);
    tree.write(dir + "/research/2026-12-11-craft-cart.md", "---\nlens: craft\n---\n");
    const partial = await resume();
    expect(partial).toContain("stop for user confirmation");
    expect(partial).toContain("continue with the craft wave");
    research(tree);
    const complete = await resume();
    expect(complete).toContain("stop for user confirmation");
    expect(complete).toContain("lock check for both lenses");
    expect(complete).toContain("offer create in this same session");
  } finally { tree.cleanup(); }
});
