import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { contextPack } from "../commands/context";
import { parseContextRequest } from "../context/request";
import { contextDeps } from "./context-fixture";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

// Starting a plan, by each way a person can ask for it, until the procedure or the refusal is on the screen.

const root = realpathSync(join(import.meta.dir, "../../../.."));
const read = (path: string) => readFileSync(join(root, "skills/spec", path), "utf8");
const block = (path: string) => `<procedure file="${join(root, "skills/spec", path)}">\n${read(path).trim()}\n</procedure>`;
let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

// Codex's own entry, with the real producer behind it and a list of every command that ran.
async function typed(skill: string, request: string, deps = contextDeps()) {
  const ran: string[] = [];
  const crew = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: "c0ffee12-0f75-4623-beeb-95b1e6509824" } });
  const answer = await runCodexCommand([skill, request], tree.root, crew, async (command, project, _, options) => {
    ran.push(command[0] ?? "");
    return contextPack(project, parseContextRequest(command.slice(1)), { ...deps, onWorkflow: options?.onWorkflow });
  });
  return { answer, ran };
}

const PARTS = { prep: ["prep.md", "references/send.md"], create: ["create.md", "references/phases.md", "references/send.md"] } as const;

test.each(["prep", "create"] as const)("%s delivers its whole procedure, typed in full or by its alias", async (mode) => {
  const { answer } = await typed("spec", mode + " coupons");
  for (const part of PARTS[mode]) expect(answer.includes(block(part)), part).toBeTrue();
  expect((await typed("spec-" + mode, "coupons")).answer).toBe(answer);
});

test.each(["prep", "create"] as const)("%s for a finished plan says where to go on and delivers nothing to follow", async (mode) => {
  tree.write("shop/docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n");
  tree.write("shop/docs/specs/alpha/progress.md", "- [ ] Phase 1 — Cart → `phases/phase-1.md`\n");
  const refusal = {
    prep: "Spec 'alpha' already exists at shop/docs/specs/alpha/. Use /spec alpha to resume or /spec alpha review.",
    create: "Spec 'alpha' already exists at shop/docs/specs/alpha/. Use /spec alpha to resume, or remove the folder first.",
  }[mode];
  for (const [skill, request] of [["spec", mode + " alpha"], ["spec-" + mode, "alpha"]] as const)
    expect(await typed(skill, request)).toEqual({ answer: refusal, ran: ["context"] });
  expect(await contextPack(tree.root, parseContextRequest([mode, "alpha"]), contextDeps())).toBe("");
  // Free words can begin with the name of another spec.
  expect((await typed("spec", mode + " alpha emails for teachers")).answer).toContain("<procedure");
});

test("the instructions state the refusals in the tool's words", () => {
  expect(read("SKILL.md")).toContain("Spec '<feature>' already exists at docs/specs/<feature>/. Use /spec <feature> to resume, or remove the folder first.");
  expect(read("prep.md")).toContain("Spec '<name>' already exists at docs/specs/<name>/. Use /spec <name> to resume or /spec <name> review.");
});

test("a plan on the board counts even where its folder isn't, but written phases without a plan can be finished", async () => {
  withSettings(tree);
  const record = fakeRecord(), phases = [phaseDoc({ id: "1" })];
  seedRecord(record, joinedDocs("alpha", phases));
  const deps = contextDeps({ runner: stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "shop.git" }]]),
    seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } });
  const create = async () => (await typed("spec-create", "alpha", deps)).answer;
  expect(await create()).toContain("already exists at docs/specs/alpha/");
  tree.spec("alpha", { "phases/phase-1.md": "# Phase 1" });
  expect(await create()).toContain("an earlier create stopped");
  joinedFiles(tree, phases);
  expect(await create()).toContain("already exists");
});

test.each(["seed.md", "product-brief.md", "research/2026-12-01-wave-1-cart.md"])("a folder with only %s goes on with prep", async (file) => {
  tree.spec("alpha", { [file]: "Coupons for teachers" });
  for (const mode of ["prep", "create"] as const) expect((await typed("spec", mode + " alpha")).answer).toContain(block(PARTS[mode][0]));
});

test("Codex can translate each command and skill the planning guides name", async () => {
  const prep = (await typed("spec-prep", "coupons")).answer;
  expect(prep).toContain(`\`spec-driven:explore-waves\` → read ${root}/skills/explore-waves/SKILL.md`);
  for (const answer of [prep, (await typed("spec-create", "coupons")).answer]) {
    expect(answer).toContain(`→ \`bun ${root}/skills/spec/tools/codex.ts X\``);
    expect(answer).not.toContain("persona-council` → read");
  }
});

test("Claude's skill gets the same procedures and the same refusal, and a command typed later gets neither", async () => {
  tree.write("git", "#!/bin/sh\necho 'not a git repository' >&2\nexit 128\n");
  chmodSync(join(tree.root, "git"), 0o755);
  tree.spec("alpha", { "progress.md": "- [ ] Phase 1 — Cart → `phases/phase-1.md`\n" });
  let started = 0;
  const answer = async (args: string[], request = "") => {
    const env = { HOME: tree.root, PATH: tree.root + ":/bin", SPEC_HUB: join(tree.root, `hub-${++started}`) };
    const child = Bun.spawn([process.execPath, join(root, "skills/spec/tools/spec.ts"), ...args], { cwd: tree.root, env, stdin: Buffer.from(request), stderr: "pipe" });
    const [out, problems, code] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
    expect(code, problems).toBe(0);
    return out;
  };
  // Started side by side: one after another they reach the time limit on a busy machine.
  await Promise.all((["prep", "create"] as const).map(async (mode) => {
    const [whole, refused, later] = await Promise.all([
      answer(["context", "-"], mode + " coupons\n"), answer(["context", "-"], mode + " alpha\n"), answer(["context", mode, "alpha"]),
    ]);
    for (const part of PARTS[mode]) expect(whole.includes(block(part)), part).toBeTrue();
    expect(refused).toContain("Spec 'alpha' already exists at docs/specs/alpha/.");
    expect(refused).not.toMatch(/<procedure|Workflow:/);
    expect(later).not.toMatch(/<procedure|already exists/);
  }));
});
