import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { contextPack } from "../commands/context";
import { procedureOf, withWorkflow } from "../context/overview";
import { parseContextRequest, SUB_COMMANDS } from "../context/request";
import { runForSession } from "../dispatch";
import { runClaudeCommand } from "../spec";
import { contextDeps, createContextFixture } from "./context-fixture";
import { crewDepsOn } from "./crew-fake-deps";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { stubRunner } from "./stub-runner";
import { createTree } from "./tree";

// Every mode by every way to ask for it: the whole procedure, a finished result, or a plain word that there is neither.

const root = realpathSync(join(import.meta.dir, "../../../.."));
const skill = join(root, "skills/spec");
const read = (file: string) => readFileSync(join(skill, file), "utf8");
const block = (file: string, from = skill) => `<procedure file="${join(from, file)}">\n${read(file).trim()}\n</procedure>`;
const THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824";
// The job decides what these two get. execute-delivery and crew-delivery cover them.
const MODES = [...SUB_COMMANDS].filter(mode => mode !== "execute" && mode !== "oversee-crew");

let shop: ReturnType<typeof createContextFixture>;
beforeEach(() => { shop = createContextFixture(); });
afterEach(() => shop.cleanup());

const plain = (request: string, more = {}) => contextPack(shop.project, parseContextRequest([request]), contextDeps(more));

async function codex(name: string, request: string, more = {}) {
  const ran: string[] = [];
  const answer = await runCodexCommand([name, request], shop.project, crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: THREAD } }), async (command, project, _, options) => {
    ran.push(command.join(" "));
    return contextPack(project, parseContextRequest(command.slice(1)), contextDeps({ ...more, onWorkflow: options?.onWorkflow }));
  });
  return { answer, ran };
}

const REQUEST: Record<string, string> = { prep: "coupons", create: "coupons", list: "" };
const requestFor = (mode: string) => REQUEST[mode] ?? "checkout";

// A finished status is its own answer, and a babysitter needs a finished group (babysit-delivery).
test.each(MODES.filter(mode => mode !== "status" && mode !== "babysit"))("%s brings its whole procedure once, in full, by its alias and with the mode last", async (mode) => {
  const words = requestFor(mode), { answer, ran } = await codex("spec", `${mode} ${words}`);
  for (const file of procedureOf(mode)) expect(answer.split(block(file)), file).toHaveLength(2);
  expect(answer).toContain("### The guide's commands in Codex");
  expect(ran).toHaveLength(1);
  expect((await codex("spec-" + mode, words)).answer).toBe(answer);
  if (words) expect((await codex("spec", `${words} ${mode}`)).answer).toBe(answer);
  expect(await plain(`${mode} ${words}`)).not.toContain("<procedure");
});

test("a finished table is the whole answer, and a layout without one brings the guide that can read it", async () => {
  const table = await plain("status checkout");
  expect(table).toContain("| Phase | Status |");
  expect((await codex("spec-status", "checkout")).answer).toBe(table);
  rmSync(join(shop.spec(), "ledger"), { recursive: true });
  expect((await codex("spec-status", "checkout")).answer).toContain(block("status.md"));
  expect(await plain("status checkout")).toBe("");
});

test.each(["status checkout --local", "list table --local", "list --json --local"])("loading the skill for `%s` shows the plain command's answer and nothing beside it", async (request) => {
  const deps = crewDepsOn(stubRunner([]), { env: { CLAUDE_CODE_SESSION_ID: "a-person" } });
  const loaded = await runClaudeCommand(["context", "-"], shop.project, deps, async () => request);
  expect(loaded).toBe(await runForSession(["context", request], shop.project, deps));
  expect(loaded).toContain("checkout");
  expect(loaded).not.toContain("Workflow:");
});

test("a paused or stale spec resumes to its report alone", async () => {
  for (const line of ["status: paused", "status: active\nstale: the till moved"]) {
    shop.write("CLAUDE.md", `---\n${line}\ncreated: a\nupdated: b\n---\n# Checkout\n`);
    expect((await codex("spec-resume", "checkout")).answer).toBe(await plain("resume checkout"));
  }
});

test.each(["resume", "execute", "babysit"])("%s without a plan says where to look and guesses no job", async (mode) => {
  const { answer } = await codex("spec", mode + " missing");
  expect(answer).toContain(`Preconditions for \`${mode}\``);
  expect(answer).not.toContain("<procedure");
  expect(await plain(mode + " missing")).toBe("");
});

test("a worker whose spec is gone stops and isn't sent into prep", async () => {
  const worker = { spec: "missing", phase: "2", cwd: shop.project, person: "anton", ofSpecCrew: false, hasClaimed: false, sentFor: {}, answerTo: () => undefined, ended: () => false };
  expect((await codex("spec", "execute missing 2", { worker })).answer).toMatch(/^Stop: missing.*report this to the overseer\.$/);
});

test("a babysitter without a spec is asked for one", async () => {
  expect((await codex("spec-babysit", "")).answer).toBe("No spec named. Ask which spec and PR group this is about.");
});

test("resume, then work: two reads, nothing written, and the procedure comes with the phase that was offered", async () => {
  for (const file of ["design.md", "technical.md"]) shop.write(file, "# Agreed");
  const runner = stubRunner([[["git", "--no-optional-locks", "status"], { stdout: "" }]]);
  const offer = await codex("spec", "resume checkout", { runner });
  expect(offer.answer).toContain("### Next chunk: Phase 2");
  const work = await codex("spec", "execute checkout 2", { runner });
  expect(work.answer).toContain("Picked: Phase 2");
  expect(work.answer).toContain(block("execute.md"));
  const contextOnly = await plain("execute checkout 2", { runner });
  expect(contextOnly).toContain("Picked: Phase 2");
  expect(contextOnly).not.toContain("<procedure");
  expect(runner.calls.filter(call => /\b(push|commit|update-ref|worktree add)\b/.test(call.join(" ")))).toEqual([]);
});

test.each([[5_000, true], [20_000, false], [40_000, false]])("a resume pack of %d characters stays whole in Claude's room, with the guide beside it or named before it", (length, fits) => {
  const pack = "p".repeat(length) + "</spec-pack>", answer = withWorkflow(pack, skill, "resume", { room: 29_000 });
  expect(answer.includes(pack)).toBeTrue();
  expect(answer.includes(block("resume.md"))).toBe(fits);
  expect(answer.slice(0, 1_000)).toContain(join(skill, "resume.md"));
  if (!fits) expect(answer.slice(0, 1_000)).toContain("Read them whole before you act");
});

test("a change of mode in a chat names every file that the entry would bring", () => {
  const rule = read("SKILL.md").split("## Changing modes in this chat")[1]!.split("\n## ")[0]!;
  for (const file of MODES.filter(mode => mode !== "review").flatMap(mode => procedureOf(mode).slice(1))) expect(rule).toContain(file);
});

test("handoff takes the recording from update and leaves its report and its closing out", () => {
  const step = read("handoff.md").split("## 1. Run the update flow")[1]!.split("\n## ")[0]!;
  for (const [number, heading] of [[2, "Load current state"], [7, "Update frontmatter"], [8, "Report and nudge"], [9, "Close the phase"]]) expect(read("update.md")).toContain(`## ${number}. ${heading}`);
  expect(step).toMatch(/§2.*§7.*Skip its report.*§8 and §9/s);
  expect(read("handoff.md").match(/SKILL\.md → \*Reports\*/g)).toHaveLength(1);
});

const candidate = createTree("procedures-");
afterAll(() => candidate.cleanup());

test("both packaged entries bring the guide, and without it they stop and still show what they read", async () => {
  copyCandidateFiles(candidate.root, { includeTests: false });
  const packaged = realpathSync(candidate.root), guides = join(packaged, "skills/spec"), home = join(packaged, "home");
  candidate.write("bin/git", "#!/bin/sh\necho 'not a git repository' >&2\nexit 128\n");
  chmodSync(join(packaged, "bin/git"), 0o755);
  let started = 0;
  const enter = async (entry: string, argv: string[], own: Record<string, string>, typed = "") => {
    const env = { HOME: home, PATH: `${join(packaged, "bin")}:/bin`, SPEC_HUB: join(packaged, `hub-${++started}`), ...own };
    const child = Bun.spawn([process.execPath, join(guides, "tools", entry), ...argv], { cwd: shop.project, env, stdin: Buffer.from(typed), stderr: "pipe" });
    const [out, code] = await Promise.all([child.stdout.text(), child.exited]);
    return { out, code };
  };
  const both = (request: string) => Promise.all([enter("spec.ts", ["context", "-"], {}, request + "\n"), enter("codex.ts", ["spec", request], { CODEX_THREAD_ID: THREAD })]);
  for (const { out, code } of await both("resume checkout")) {
    expect(code, out).toBe(0);
    expect(out).toContain(block("resume.md", guides));
    expect(out).toContain("### Next chunk: Phase 2");
  }
  rmSync(join(guides, "resume.md"));
  for (const { out, code } of await both("resume checkout")) {
    expect(code).toBe(1);
    expect(out).toMatch(/: Stop before you change.*resume\.md is missing or empty.*### Next chunk: Phase 2/s);
    expect(out).not.toContain("<procedure");
  }
});
