import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { SUB_COMMANDS } from "../context/request";
import { parseFrontmatter } from "../core/frontmatter";
import { outlineMarkdown } from "../core/markdown";
import { parsePhaseTitle } from "../core/phase-title";
import { parsePhaseLines } from "../core/progress";
import { inspectCandidate } from "../runtime/codex/candidate";
import { ALIASES } from "../runtime/codex/invocation";
import { PERSONAS, REVIEWERS } from "../runtime/codex/personas";
import { COMMANDS } from "../spec";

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

function table(text: string, heading: string) {
  const rows: string[][] = [];
  let cells: string[] = [];
  let section = "";
  Bun.markdown.render(text, {
    heading: (name) => section = name,
    link: (label, { href }) => "[" + label + "](" + href + ")",
    td: (cell) => { cells.push(cell.trim()); return cell; },
    tr: (row) => {
      if (section === heading && cells.length) rows.push(cells);
      cells = [];
      return row;
    },
  });
  return rows;
}

const list = (cell: string) => cell.split(",").map((name) => name.trim());

function assignments(heading: string, text = matrix) {
  const owners = new Map<string, string[]>();
  for (const [items, ids, proof] of table(text, heading)) {
    if (!items || !ids || !proof) throw Error("Incomplete parity row in " + heading);
    const assigned = list(ids);
    for (const id of assigned) if (!id || !phases.has(id)) throw Error(items + " has unknown phase " + id);
    for (const name of list(items)) {
      if (!name || owners.has(name)) throw Error("Invalid or duplicate " + heading + " entry: " + name);
      owners.set(name, assigned);
    }
  }
  return owners;
}

function verify(heading: string, live: Iterable<string>, required: Record<string, string>) {
  const assigned = assignments(heading);
  expect([...assigned.keys()].sort(), heading).toEqual([...live].sort());
  for (const [names, ids] of Object.entries(required)) {
    for (const name of names.split(" ")) {
      expect(assigned.get(name), heading + " / " + name).toEqual(expect.arrayContaining(ids.split(" ")));
    }
  }
}

test("mode assignments cover the parser, skill hint, dispatch table and packaged instructions", () => {
  verify("Public modes", SUB_COMMANDS, {
    idea: "2e 4a", prep: "4a 4b 3a", create: "2e 4a 4b", review: "4b 3a",
    resume: "2a 4 4d 2f", execute: "2a 4 4c 4d 2d 2f", update: "2a 4d 2e 2f",
    handoff: "2a 4d 2f 3a", status: "2b 4 2f", list: "2b 2e", babysit: "3a 3c", "oversee-crew": "3b 3c",
  });
  const { data, body } = frontmatter("skills/spec/SKILL.md");
  const modes = [...SUB_COMMANDS].sort();
  expect(String(data["argument-hint"]).split(" ")[0]?.split("|").sort()).toEqual(modes);
  const manual = outlineMarkdown(body).paragraphs.find(({ text }) => text.startsWith("Sub-command set:"));
  expect(list(manual?.text.replace(/^Sub-command set: |\.$/g, "") ?? "").sort()).toEqual(modes);
  const dispatch = table(body, "Sub-command parse");
  expect(dispatch.map(([mode]) => mode).sort()).toEqual(modes);
  for (const [mode, action] of dispatch) {
    expect(action).toContain("](" + mode + ".md)");
    expect(read("skills/spec/" + mode + ".md").trim()).not.toBeEmpty();
  }
});

test("every dispatcher command has an owner and retains its baseline obligations", () => {
  verify("Command families", Object.keys(COMMANDS), {
    context: "2a 2b 4 2f", "doctor lessons": "2a 4c", "graph ready gates playbooks settings": "4 4a 2f",
    "board list": "2b 2c 2e", session: "2c 2e", "claim trees": "2d 2f", phase: "2a 2e 2f",
    "record join plan": "2e", "card question page": "2e 3c", "focus owner ship spec-status": "2e 2f",
    "push publish-docs sync-main resolve-docs merge-back close-check": "2f", launch: "4d 4b 3 3a 3b",
    pr: "2e 2f 3a 3c", crew: "3b 3c",
  });
});

test("an empty, withdrawn, unknown or duplicate assignment never counts as coverage", () => {
  const fixture = "## Public modes\n\n| Mode | Phases | Proof |\n|---|---|---|\n| prep | 4a | Plan |\n";
  expect(assignments("Public modes", fixture).get("prep")).toEqual(["4a"]);
  for (const row of ["| idea |  |", "| idea | 5 |", "| idea | 4a, 99 |", "| prep | 4a |"]) {
    expect(() => assignments("Public modes", fixture + row + " Capture |")).toThrow();
  }
});

test("both hosts have one matching alias per public mode", () => {
  const aliases = new Map([...SUB_COMMANDS].map((mode) => ["skills/spec-" + mode + "/SKILL.md", mode]));
  expect(ALIASES).toEqual(aliases);
  expect(files("skills/spec-*/SKILL.md")).toEqual([...aliases.keys()].sort());
  for (const [file, mode] of aliases) {
    const { data, body } = frontmatter(file);
    expect(data.name, file).toBe("spec-" + mode);
    expect(data, file).not.toHaveProperty("hooks");
    expect(data["disable-model-invocation"], file).toBe(true);
    expect(body, file).toContain("skill `spec-driven:spec` with args `" + mode + " $ARGUMENTS`");
    expect(body, file).toContain("[main skill](../spec/SKILL.md)");
    expect(body, file).toContain("--skill");
    expect(body, file).toContain("--request");
  }
});

test("the native manifests, default discovery paths and required support files ship together", () => {
  expect(inspectCandidate(root)).toMatchObject({ ok: true });
  expect(realpathSync(join(root, "hooks/hooks.json"))).toBe(join(root, "hooks/hooks.json"));
  const claude = JSON.parse(read(".claude-plugin/plugin.json"));
  for (const key of ["hooks", "skills", "agents"]) expect(claude).not.toHaveProperty(key);
  expect(JSON.parse(read(".claude-plugin/marketplace.json")).plugins).toContainEqual(
    expect.objectContaining({ name: claude.name, version: claude.version, source: "./" }),
  );
  for (const path of ["spec/crew-brief.md", "spec/legacy-layout.md", "spec/archetypes.md",
    "persona-council/references/design.md", "persona-council/references/rank.md"]) {
    expect(read("skills/" + path).trim(), path).not.toBeEmpty();
  }
});

const entryScripts = new Map([
  ["bun ${CLAUDE_SKILL_DIR}/tools/spec.ts", "skills/spec/tools/spec.ts"],
  ["bash ${CLAUDE_SKILL_DIR}/scripts/spec-bump.sh", "skills/spec/scripts/spec-bump.sh"],
  ["bun <plugin-root>/skills/spec/tools/codex.ts", "skills/spec/tools/codex.ts"],
  ["bun <plugin-root>/skills/spec/tools/runtime/codex/record-status.ts", "skills/spec/tools/runtime/codex/record-status.ts"],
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
  const scripts = new Set(files("skills/spec/*.md").flatMap(file => instructionScripts(file, read(file))));
  expect([...scripts].sort()).toEqual([...entryScripts.values()].sort());
  for (const path of scripts) expect(read(path).trim(), path).not.toBeEmpty();
});

test("a valid invocation cannot mask a stale script path in the same instructions", () => {
  const valid = '!`bun "${CLAUDE_SKILL_DIR}/tools/spec.ts" context -`\nbun <actual-plugin-root>/skills/spec/tools/codex.ts --assets';
  for (const stale of [
    'Run `bun "${CLAUDE_SKILL_DIR}/tools/missing.ts" context --check-hosts`.',
    "bash ${CLAUDE_SKILL_DIR}/scripts/missing.sh --now",
    "bun <plugin-root>/skills/spec/tools/missing.ts --observe",
  ]) expect(() => instructionScripts("fixture.md", valid + "\n" + stale)).toThrow("missing.");
});

test("shipped tool imports resolve inside the package without test helpers or node_modules", () => {
  const assets = new Set(files("skills/**/*").filter((file) => !file.includes("/tests/")));
  const scanners = { ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }) };
  const leaks: string[] = [];
  for (const file of assets) {
    if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file)) continue;
    const scanner = file.endsWith("x") ? scanners.tsx : scanners.ts;
    for (const { path } of scanner.scanImports(read(file).replace(/^#!.*/, ""))) {
      if (isBuiltin(path)) continue;
      if (!path.startsWith(".") || !assets.has(relative(root, Bun.resolveSync(path, join(root, dirname(file)))))) {
        leaks.push(file + " imports " + path);
      }
    }
  }
  expect(leaks).toEqual([]);
});

test("shared review prompts and native reviewer bindings name the same five specialists", () => {
  const prompts: string[] = [];
  Bun.markdown.render(read("skills/spec/review.md"), {
    heading: (text, { level }) => {
      const role = /^Agent \d+: (.+)$/.exec(text)?.[1];
      if (level === 3 && role) prompts.push(role);
      return text;
    },
  });
  expect(prompts.sort()).toEqual([...REVIEWERS].sort());
  expect([...REVIEWERS, "debugger", "deep-research-analyst"].sort()).toEqual([...PERSONAS].sort());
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
  verify("Packaged personas and skills", actual, {
    [personas]: "4b", spec: "4", "explore-waves": "4a 4b 4d", "phase-preflight persona-council": "4d 4b",
    "structural-principles code-quality-review": "4b",
  });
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
  const plugin = (script: string) => handler(script, 5, "${CLAUDE_PLUGIN_ROOT}");
  const native = (timeout: number) => handler("codex", timeout, "${PLUGIN_ROOT}");
  const matcher = "Write|Edit|MultiEdit";
  const expected = {
    skill: {
      PreToolUse: [{ matcher, hooks: [skill("lesson-recall"), skill("plan-changed")] }],
      PostToolUse: [{ matcher, hooks: [skill("spec-file-check")] }, { matcher: "*", hooks: [skill("context-budget", 5)] }],
    },
    claude: {
      PostToolUse: [{ matcher: matcher + "|NotebookEdit", hooks: [plugin("spec-writes")] }],
      Stop: [{ hooks: [plugin("unsaved-work")] }],
    },
    codex: {
      PreToolUse: [{ matcher: "^apply_patch$", hooks: [native(10)] }],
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
  const names = Object.entries(expected).flatMap(([scope, events]) =>
    Object.keys(events).map((event) => scope + "/" + event));
  verify("Hook registrations", names, { [names.join(" ")]: "4c" });
});
