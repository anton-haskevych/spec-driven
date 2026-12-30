import { table } from "./parity-table";
import { instructionFiles, linkedProcedure } from "./instructions";
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { guideFile, SUB_COMMANDS } from "../context/request";
import { openingOf, withWorkflow } from "../context/overview";
import { parseFrontmatter } from "../core/frontmatter";
import { outlineMarkdown } from "../core/markdown";
import { parsePhaseTitle } from "../core/phase-title";
import { parsePhaseLines } from "../core/progress";
import { inspectCandidate } from "../runtime/package/candidate";
import { ALIASES, PERSONAS, REVIEWERS } from "../runtime/package/contents";
import { COMMANDS } from "../dispatch";
import { runCodexCommand } from "../codex";
import { crewDepsOn } from "./crew-fake-deps";
import { stubRunner } from "./stub-runner";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const spec = "docs/specs/codex-runtime-support";
const read = (path: string) => readFileSync(join(root, path), "utf8");
const files = (pattern: string) => [...new Bun.Glob(pattern).scanSync({ cwd: root })].sort();
const matrix = read(spec + "/workflow-parity.md");
const phases = new Set(parsePhaseLines(read(spec + "/progress.md")).map(({ title }) => parsePhaseTitle(title, "").id));

function frontmatter(file: string) {
  const parsed = parseFrontmatter(read(file));
  if (parsed.kind !== "ok") throw Error("Missing or invalid frontmatter in " + file);
  return parsed;
}

const list = (cell: string) => cell.split(",").map((name) => name.trim());

function assignments(heading: string) {
  const owners = new Map<string, string[]>();
  for (const [items, ids, proof] of table(matrix, heading)) {
    if (!items || !ids || !proof) throw Error("Incomplete parity row in " + heading);
    const assigned = list(ids);
    if (new Set(assigned).size !== assigned.length) throw Error("Duplicate phase in " + items);
    for (const id of assigned) if (!id || !phases.has(id)) throw Error(items + " has unknown phase " + id);
    for (const name of list(items)) {
      if (!name || owners.has(name)) throw Error("Invalid or duplicate " + heading + " entry: " + name);
      owners.set(name, assigned);
    }
  }
  return owners;
}

function verify(heading: string, live: Iterable<string>) {
  expect([...assignments(heading).keys()].sort(), heading).toEqual([...live].sort());
}

test("mode assignments cover the parser, skill hint, dispatch table and packaged instructions", () => {
  verify("Public modes", SUB_COMMANDS);
  const { data, body } = frontmatter("skills/spec/SKILL.md");
  const modes = [...SUB_COMMANDS].sort();
  expect(String(data["argument-hint"]).split(" ")[0]?.split("|").sort()).toEqual(modes);
  const manual = outlineMarkdown(body).paragraphs.find(({ text }) => text.startsWith("Sub-command set:"));
  expect(list(manual?.text.replace(/^Sub-command set: |\.$/g, "") ?? "").sort()).toEqual(modes);
  const dispatch = table(body, "Sub-command parse");
  expect(dispatch.map(([mode]) => mode).sort()).toEqual(modes);
  for (const [mode, action] of dispatch) {
    if (!mode) throw Error("Missing public mode in dispatch table");
    const file = guideFile(mode);
    expect(action).toContain("](" + file + ")");
    const source = read("skills/spec/" + file);
    const guide = Bun.markdown.html(source);
    expect(guide, mode).toMatch(/^<h1>[^<]+<\/h1>\s*<h2>Overview<\/h2>\s*(<p>[^<]+<\/p>\s*){1,2}<h[1-6]>/);
    expect(guide.match(/<h2>Overview<\/h2>/g), mode).toHaveLength(1);
    expect(openingOf(source), mode).toBe(source.split(/^## Overview$/m)[1]?.split(/^#{1,6} /m)[0]?.trim());
  }
});

test("every dispatcher command has an owner", () => {
  verify("Command families", Object.keys(COMMANDS));
});

test("both hosts have one matching alias per public mode", () => {
  const aliases = new Map([...SUB_COMMANDS].map((mode) => ["skills/spec-" + mode + "/SKILL.md", mode]));
  expect(ALIASES).toEqual(aliases);
  const standalone = assignments("Packaged personas and skills");
  const folders = readdirSync(join(root, "skills")).filter(name => name.startsWith("spec-") && !standalone.has(name));
  expect(folders.sort()).toEqual([...SUB_COMMANDS].map(mode => "spec-" + mode).sort());
  for (const [file, mode] of aliases) {
    const { data, body } = frontmatter(file);
    expect(data.name, file).toBe("spec-" + mode);
    expect(data, file).not.toHaveProperty("hooks");
    expect(data["disable-model-invocation"], file).toBe(true);
    const routes = body.split(/\n\s*\n/);
    const claude = routes.find(route => route.includes("Claude"));
    const native = routes.find(route => route.includes("Codex"));
    expect(claude, file).toContain("`spec-driven:spec` with args `" + mode + " $ARGUMENTS`");
    for (const token of ["(../spec/SKILL.md)", "`spec-" + mode + "`", "argument text"]) expect(native, file).toContain(token);
    expect(native, file).not.toContain("$ARGUMENTS");
  }
});

test("the packaged candidate passes manifest, discovery and required file checks", () => {
  expect(inspectCandidate(root)).toMatchObject({ ok: true });
});

const entryScripts = new Map([
  ["bun ${CLAUDE_SKILL_DIR}/tools/spec.ts", "skills/spec/tools/spec.ts"],
  ["bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh", "skills/spec/scripts/spec-bump.sh"],
  ["bun <plugin-root>/skills/spec/tools/codex.ts", "skills/spec/tools/codex.ts"],
]);

function instructionScripts(file: string, text: string) {
  const command = /\b(bun|bash)\s+["']?((?:\$\{CLAUDE_SKILL_DIR\}|<(?:actual-)?plugin-root>)\/[^\s"'`]+)/g;
  return [...text.matchAll(command)].map(([match, runner, target]) => {
    const invocation = `${runner} ${target}`.replace("<actual-plugin-root>", "<plugin-root>");
    const path = entryScripts.get(invocation);
    if (!path) throw Error(file + " invokes an unassigned script: " + match);
    return path;
  });
}

test("Claude and Codex instructions invoke the packaged entry scripts", () => {
  const scripts = new Set(instructionFiles().flatMap(file => instructionScripts(file, read(file))));
  expect([...scripts].sort()).toEqual([...entryScripts.values()].sort());
  for (const path of scripts) expect(read(path).trim(), path).not.toBeEmpty();
});

test("a valid invocation cannot mask a stale script path in the same instructions", () => {
  const valid = '!`bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context -`\nbun <actual-plugin-root>/skills/spec/tools/codex.ts --assets';
  for (const stale of [
    'Run `bun "${CLAUDE_SKILL_DIR}/tools/missing.ts" context --check-hosts`.',
    "bash ${CLAUDE_SKILL_DIR}/scripts/missing.sh --now",
    "bun <plugin-root>/skills/spec/tools/missing.ts --anything",
  ]) expect(() => instructionScripts("fixture.md", valid + "\n" + stale)).toThrow("missing.");
});

test("shared review prompts and native reviewer bindings name the same five specialists", () => {
  const review = read("skills/spec/review.md");
  const guide = linkedProcedure(review, /^## 3\. Launch 5 /m);
  expect(review).not.toContain("## Output contract");
  expect(guide).toContain("verbatim");
  expect(guide).toContain("verdict: sound | fix-then-proceed | rethink");
  expect(review).toContain("plan show <name> --phase <id> --json");
  const duties = {
    "principal-engineer": /reversibility/i,
    "integration-architect": /all callers/i,
    "adversarial-tester": /lifecycle.*filter/is,
    "code-quality-reviewer": /actual files/i,
    "prior-art-reviewer": /lessons recall.*exemplars.*file:line/is,
  };
  for (const role of REVIEWERS) {
    const prompt = guide.split(": " + role + "\n")[1]?.split(/^### /m)[0];
    expect(prompt, role).toMatch(duties[role]);
    if (role === "integration-architect") {
      for (const duty of [/each phase/i, /one kind/i, /input.*wait/i]) expect(prompt).toMatch(duty);
    }
  }
  const prompts: string[] = [];
  Bun.markdown.render(guide, {
    heading: (text, { level }) => {
      const role = /^Agent \d+: (.+)$/.exec(text)?.[1];
      if (level === 3 && role) prompts.push(role);
      return text;
    },
  });
  expect(prompts.sort()).toEqual([...REVIEWERS].sort());
  expect([...REVIEWERS, "debugger", "deep-research-analyst"].sort()).toEqual([...PERSONAS].sort());
});

test("a review lead receives the council call, five briefs and completion rules in order", async () => {
  const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: "c0ffee12-0f75-4623-beeb-95b1e6509824" } });
  const answer = await runCodexCommand(["spec-review", "alpha"], root, deps, async (_command, _project, _deps, options) => {
    options?.onWorkflow?.("review");
    return "main folder: stale";
  });
  const inOrder = ["main folder: stale", "session register review", "`spec-driven:persona-council`",
    "I want to make sure that this whole spec has clean architecture, clean layers, and no code smells. I want to make sure that it's just built in a proficient, logical way that doesn't have any hidden or untested logic.",
    "## 8. Report and stop", ...["principal-engineer", "integration-architect", "adversarial-tester", "code-quality-reviewer", "prior-art-reviewer"].map((role, at) => `### Agent ${at + 1}: ${role}`),
    "verdict: sound | fix-then-proceed | rethink", "### Reviewers"];
  const places = inOrder.map(part => answer.indexOf(part));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(read("skills/persona-council/SKILL.md")).toMatch(/caller.*question.*word for word/is);
});

test.each([...SUB_COMMANDS].filter(mode => !["execute", "oversee-crew"].includes(mode)))("Claude shows a longer answer than this only as a preview, so %s stays below it", (mode) => {
  const limit = 30_000, roomForPathsAndWarnings = 2_000;
  expect(withWorkflow("", join(root, "skills/spec"), mode).length).toBeLessThan(limit - roomForPathsAndWarnings);
});

// The order in which an agent reads what it has to do. A step that is gone or comes too early fails here.
const PLANNING = {
  prep: ["session register prep <name>", "**Exists, seeded**", "**Saved brief** → read it, the stub", "`spec-driven:explore-waves`", "## Stage 1", "**≤ 30 lines",
    "Keep what the brief leaves out", "show the saved brief and what the stub keeps", "**Then stop and wait.**",
    "In Codex use one `spawn_agent`", "This product brief is your contract", "A missing or failed report is a gap", "## Stage 6", "[create.md](create.md) and the [phase rules](references/phases.md) whole", "# Send to origin"],
  create: ["existing plan first. If one exists, say so and stop", "grants no permission to implement", "session register create <name>", "look for a plan again", "Read the stub `CLAUDE.md`", "show it and wait", "A `seed.md` or research, but no brief?",
    "what each limit covers", "### 2. Decide", "The user approves the design", "stop and agree on them with the user", "#### Cut what nobody asked for", "compare the phases with everything the user asked for", "### 6. Write", "templates.md) whole now", "`board record on`", "then replace the stub", "card cover <id> <name>", "## After writing",
    "this spec's review at 1", "Stay in the author role", "## Work kinds", "### Which phase waits", "## Phase edges", "# Send to origin"],
};

test.each(Object.entries(PLANNING))("%s arrives with its stops, calls and sending in order", (mode, steps) => {
  const answer = withWorkflow("", join(root, "skills/spec"), mode);
  let last = -1;
  for (const step of steps) {
    const at = answer.indexOf(step, last + 1);
    expect(at, step).toBeGreaterThan(last);
    last = at;
  }
  expect(answer).not.toContain("$ARGUMENTS");
  expect(answer).not.toContain("five specialists");
});

test("the templates write a board plan only after every other file, the ledger index included", () => {
  const templates = read("skills/spec/references/templates.md");
  const board = templates.indexOf("## With the board on");
  for (const file of ["CLAUDE.md", "design.md", "technical.md", "progress.md", "pr-opening.md", "code-map.md", "ledger/INDEX.md"])
    expect(templates.lastIndexOf("#### `docs/specs/<name>/" + file, board), file).toBeGreaterThan(-1);
  expect(templates.slice(board)).not.toMatch(/^#+ (?!With)/m);
});

test("the quality reviewer preloads its two skills by names Claude resolves, structure first", () => {
  expect(frontmatter("agents/code-quality-reviewer.md").data.skills).toEqual(["spec-driven:structural-principles", "spec-driven:code-quality-review"]);
});

test("canonical agents and support skills retain their names, phases and scope", () => {
  const agents = files("agents/**/*.md");
  const skills = files("skills/**/SKILL.md").filter((file) => !ALIASES.has(file));
  const personas = "adversarial-tester code-quality-reviewer debugger deep-research-analyst integration-architect principal-engineer prior-art-reviewer";
  expect(personas.split(" ")).toEqual([...PERSONAS].sort());
  expect(agents).toEqual(PERSONAS.map((name) => "agents/" + name + ".md").sort());
  const actual = [...agents, ...skills].map((file) => {
    const { data, body } = frontmatter(file);
    const name = file.startsWith("agents/") ? basename(file, ".md") : basename(dirname(file));
    if (file.startsWith("skills/")) expect(file).toBe("skills/" + name + "/SKILL.md");
    expect(data.name, file).toBe(name);
    expect(body.trim(), file).not.toBeEmpty();
    if (name !== "spec") expect(data, file).not.toHaveProperty("hooks");
    return name;
  });
  verify("Packaged personas and skills", actual);
});

function handler(script: string, timeout: number, variable: string) {
  const invoke = 'bun "' + variable + '/skills/spec/tools/hooks/' + script + '.ts"';
  const command = variable === "${PLUGIN_ROOT}" ? invoke
    : 'command -v bun >/dev/null 2>&1 && [ -n "' + variable + '" ] && ' + invoke + " || true";
  expect(read("skills/spec/tools/hooks/" + script + ".ts").trim(), script).not.toBeEmpty();
  return { type: "command", command, timeout };
}

test("hook assignments preserve the host, scope, event, matcher and packaged command", () => {
  const skill = (script: string, timeout = 10) => handler(script, timeout, "$CLAUDE_PLUGIN_ROOT");
  const plugin = (script: string, timeout = 5) => handler(script, timeout, "${CLAUDE_PLUGIN_ROOT}");
  const native = (timeout: number) => handler("codex", timeout, "${PLUGIN_ROOT}");
  const matcher = "Write|Edit|MultiEdit";
  const expected = {
    skill: {
      PreToolUse: [{ matcher, hooks: [skill("lesson-recall")] }],
      PostToolUse: [{ matcher, hooks: [skill("spec-file-check")] }],
      PostToolBatch: [{ hooks: [skill("after-step")] }],
    },
    claude: {
      SessionStart: [{ matcher: "startup|resume|compact", hooks: [plugin("hub-news", 10)] }],
      UserPromptSubmit: [{ hooks: [plugin("hub-news", 10)] }],
      PostToolUse: [{ matcher: matcher + "|NotebookEdit", hooks: [plugin("spec-writes")] }],
      Stop: [{ hooks: [plugin("unsaved-work")] }],
    },
    codex: {
      SessionStart: [{ matcher: "resume", hooks: [native(10)] }],
      UserPromptSubmit: [{ hooks: [native(10)] }],
      PostToolUse: [{ hooks: [native(10)] }],
      Stop: [{ hooks: [native(5)] }],
      SessionEnd: [{ hooks: [native(3)] }],
    },
  };
  expect({
    skill: frontmatter("skills/spec/SKILL.md").data.hooks,
    claude: JSON.parse(read("hooks/hooks.json")).hooks,
    codex: JSON.parse(read("codex-hooks/hooks.json")).hooks,
  }).toEqual(expected);
});
