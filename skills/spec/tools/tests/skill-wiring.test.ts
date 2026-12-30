import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import GithubSlugger from "github-slugger";
import { instructionFiles, linkedProcedure } from "./instructions";
import { PHASE_USAGE } from "../commands/phase";
import { hasEvidence } from "../core/checkbox";
import { ON_BOARD, phaseFileText } from "../phases/template";
import { manualReadLine } from "../plan/banner";
import { COMMANDS } from "../dispatch";

const packaged = (file: string) => readFileSync(join(import.meta.dir, "../../../..", file), "utf8");
const read = (file: string) => packaged("skills/spec/" + file);
const skill = read("SKILL.md");
const execute = read("execute.md");
const start = read("references/start-phase.md");
const section = (heading: string) => skill.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";

function overview(mode: string) {
  const text = read(mode + ".md").split(/^## Overview$/m)[1]?.split(/^#{1,6} /m)[0];
  if (!text) throw Error(mode + " is missing its opening Overview");
  return text.trim().replace(/\s+/g, " ");
}

test("the review opening separates the sender from the lead and orders both rounds", () => {
  const review = overview("review");
  expect(review).toMatch(/prepped or created.*launch.*once.*stop.*register/i);
  expect(review).toMatch(/register.*council.*verif.*fork.*appl.*refresh.*five (independent )?specialists/i);
  expect(review).toMatch(/specialists.*synthesi.*commit.*publication/i);
  expect(review).toMatch(/missing.*incomplete|incomplete.*missing/i);
  const corrections = navigation(read("review.md").split("### Spec corrections")[1]?.split(/^### /m)[0] ?? "");
  expect(corrections.links).toContain("references/plan-changes.md#move-a-pending-design-approval");
  expect(corrections.links).toContain("references/plan-changes.md#retire-a-phase");
});

test("planning openings keep the brief and phase decisions separate", () => {
  expect(overview("card")).toMatch(/question.*without saving.*card.*board.*file/i);
  expect(overview("prep")).toMatch(/confirm.*brief.*investigate.*create.*same (chat|session)/i);
  expect(overview("create")).toMatch(/existing plan.*revis.*approv.*phases.*writ.*independent review/i);
  expect(overview("update")).toMatch(/evidence.*revision.*ledger.*handoff/i);
});

function navigation(markdown: string) {
  const slugger = new GithubSlugger();
  const topics: string[] = [];
  const anchors = new Set<string>();
  const links: string[] = [];
  Bun.markdown.render(markdown, {
    heading(text, { level }) {
      const id = slugger.slug(text);
      anchors.add(id);
      if (level === 2) topics.push(id);
      return text;
    },
    link(label, { href }) {
      if (!/^[a-z]+:/i.test(href)) links.push(href);
      return label;
    },
  });
  return { anchors, links, topics };
}

test("phase authors, reviewers and executors use the same work kinds", () => {
  for (const mode of ["SKILL", "create", "update", "execute", "review", "archetypes"]) {
    expect(navigation(read(mode + ".md")).links, mode).toContain("references/phases.md#work-kinds");
  }
});

test("create and update route dependency edits to the wait decision", () => {
  for (const mode of ["create", "update"]) {
    expect(navigation(read(mode + ".md")).links, mode).toContain("references/phases.md#which-phase-waits");
  }
});

test("crew and PR openings keep ownership and holds through interruptions", () => {
  const crew = overview("oversee-crew");
  expect(crew).toMatch(/briefing.*successor.*pause/i);
  expect(crew).toMatch(/rotation.*until.*transfer.*fail.*hand[ -]?off.*without.*successor/i);
  expect(overview("babysit")).toMatch(/hold.*head.*green.*label.*stop/i);
});

test.each(["status", "list"])("%s keeps a local request local through the last line", mode => {
  expect(overview(mode)).toMatch(/local.*warnings.*stop.*(live|fetch)/i);
});

test("guide links and heading fragments resolve from the file containing the link", () => {
  const guides = new Map(instructionFiles().map(file => [file, navigation(packaged(file))]));
  for (const [file, { links }] of guides) {
    for (const link of links) {
      const [path, fragment] = link.split("#");
      const target = path ? join(dirname(file), path) : file;
      expect(target, file).toStartWith("skills/");
      const page = guides.get(target) ?? navigation(packaged(target));
      if (fragment) expect(page.anchors, file + " → " + link).toContain(decodeURIComponent(fragment));
    }
  }
});

test("the Tools index leads to every operation in the packaged catalog", () => {
  const topics = instructionFiles().filter(path => path.startsWith("skills/spec/references/tools/"))
    .flatMap(path => navigation(packaged(path)).topics.map(id => path.slice("skills/spec/".length) + "#" + id));
  expect(topics).not.toBeEmpty();
  const index = navigation(section("Tools")).links.filter(link => link.startsWith("references/tools/"));
  expect(index.sort()).toEqual(topics.sort());
});

test("decision links lead to the matching command syntax", () => {
  for (const [file, command, topic] of [
    ["prep.md", "session", "sessions"], ["create.md", "session", "sessions"], ["review.md", "session", "sessions"],
    ["references/start-phase.md", "trees", "trees"], ["references/start-phase.md", "claim", "claims"], ["references/crew/other-lines.md", "trees", "trees"],
    ["list.md", "board", "board"],
  ] as const) {
    const reference = navigation(read(file)).links.find(link => link.endsWith("#" + topic));
    if (!reference) throw Error(`${file} needs a link to ${topic}`);
    const path = join(dirname(file), reference.split("#")[0]!);
    const entry = read(path).split(/^## /m).find(part => part.toLowerCase().startsWith(topic + "\n"));
    const example = entry?.match(/tools\/spec\.ts ([^`]+)/)?.[1];
    expect(example, reference).toStartWith(command + " ");
    expect(COMMANDS[command]?.usage, reference).toStartWith(example!);
  }
  expect(start).toMatch(/tools\/spec\.ts trees place .*tools\/spec\.ts claim take /s);
});

test("a supplied status ends at its table and prep and create keep the batch check", () => {
  expect(read("status.md")).toMatch(/<spec-pack>.*table.*stop\./);
  expect(section("Tools")).toContain("doctor <name> --file");
  for (const file of ["prep.md", "create.md"]) expect(navigation(read(file)).links).toContain("references/tools/checks.md#check-edited-files-together");
});

test("stale specs prompt review, which can clear the flag", () => {
  for (const file of ["execute.md", "resume.md"]) {
    expect(read(file)).toMatch(/`Stale: <text>`.*`\/spec review <spec>`/);
  }
  expect(read("review.md")).toContain("delete the `stale:` line");
  expect(read("list.md")).toMatch(/`stale`.*`stale:`/);
  const layout = linkedProcedure(skill, /Spec layout and writing/);
  for (const note of ["`stale:", "`dropped:"]) expect(layout).toContain(note);
});

describe("next sessions wiring", () => {
  test("the session menu exposes the fields needed to launch the selected row", () => {
    const block = section("Next sessions");
    for (const field of ["`spec`", "`phase`", "`title`", "`next`", "`target`", "`treeBusy`"]) expect(block).toContain(field);
    expect(block).toContain("launch <row.next> <spec> [<phase>]");
    for (const file of ["list.md", "handoff.md"]) expect(read(file)).toContain("SKILL.md → *Next sessions*");
  });

  test("prep keeps create in this session and create offers review first", () => {
    for (const text of [skill, read("prep.md")]) expect(text).toContain("Prep and create are one session");
    expect(section("Next sessions")).toContain("never lists its own spec's `create` row");
    expect(read("create.md")).toContain("review at 1");
    expect(read("create.md")).toContain("launch review <spec>");
  });
});

describe("execution wiring", () => {
  test("prep and execute use bundled Explore Waves with distinct scopes before preflight", () => {
    const prep = read("prep.md").split("## Stage 1")[0] ?? "";
    const recon = execute.split("`spec-driven:phase-preflight`")[0] ?? "";
    const waves = read("../explore-waves/SKILL.md");
    for (const [step, lens] of [[prep, "spec-prep"], [recon, "phase-exec"]] as const) {
      expect(step).toContain("spec-driven:explore-waves");
      expect(step).toContain("(../explore-waves/SKILL.md)");
      expect(step).toContain(lens);
      expect(waves).toContain(lens);
    }
    expect(prep).toContain("one wave");
    expect(read("resume.md")).toContain("(execute.md#1-load-the-principles)");
  });

  test("execute takes the top ready row and handles preflight defaults and forks", () => {
    expect(execute).toMatch(/board ready --for me --json --local`.*take its top row/);
    const preflight = read("../phase-preflight/SKILL.md");
    for (const label of ["Defaults applied", "Forks for you"]) {
      expect(preflight).toContain("## " + label);
      expect(execute).toContain("*" + label + "*");
    }
    expect(execute).toContain("A fork stops the chunk");
  });

  test("preflight precedes code council and both precede the chunk goal", () => {
    const preflight = execute.indexOf("`spec-driven:phase-preflight`");
    const council = execute.indexOf("`spec-driven:persona-council` with args `code <spec> phase <N> <chunk>`");
    expect(preflight).toBeGreaterThan(-1);
    expect(council).toBeGreaterThan(preflight);
    expect(execute.indexOf("State the chunk goal")).toBeGreaterThan(council);
    expect(read("../persona-council/SKILL.md")).toContain("references/code.md");
    const code = read("../persona-council/references/code.md");
    expect(code).toContain("-council-plan.md");
    expect(code).toContain("## Forks for you");
  });

  test("phase tick accepts the evidence for crew self-approval", () => {
    const evidence = /--evidence "(self-approved per [^"]+)"/.exec(start)?.[1];
    expect(evidence).toContain("crew.self-approve");
    expect(hasEvidence((evidence ?? "").replace("<YYYY-MM-DD>", "2026-10-13"))).toBe(true);
  });
});

describe("reports wiring", () => {
  test("work reports share the same headers and use the phase outcome", () => {
    const reports = section("Reports");
    for (const label of ["Impact:", "On merge:", "Left:", "**Outcome**"]) expect(reports).toContain(label);
    for (const file of ["execute.md", "handoff.md", "update.md", "review.md"]) expect(read(file), file).toContain("SKILL.md → *Reports*");
  });

  test("review and preflight share the defaults rule", () => {
    const defaults = section("Say if wrong");
    expect(defaults).toContain("`Say if wrong:`");
    expect(read("review.md")).toContain("SKILL.md → *Say if wrong*");
    expect(read("../phase-preflight/SKILL.md")).toContain("../spec/SKILL.md` → *Say if wrong*");
  });
});

test("ordinary entry leaves templates, revisions, research naming and publication recovery to their callers", () => {
  for (const example of ["## File tree", "## Ledger entry format", "moveRemainingTasks", "YYYY-MM-DD-<chunk>", "resolve-docs <name> --push"]) {
    expect(skill, example).not.toContain(example);
  }
  expect(read("execute.md")).toContain("references/writing.md#reviews-and-research-semantics");
  expect(read("handoff.md")).toContain("references/writing.md#in-flight-semantics");
  expect(read("update.md")).toContain("references/plan-changes.md#revise-existing-work-together");
});

describe("plan changes wiring", () => {
  test("the plan instructions list every phase action", () => {
    const planChanges = linkedProcedure(skill, /^## Plan changes$/m);
    for (const [, action] of PHASE_USAGE.matchAll(/(?:^|\| )phase ([a-z]+) /g)) expect(planChanges).toContain(`\`phase ${action}`);
  });

  test("plan edits join and create applies the plan on the board", () => {
    for (const file of ["references/start-phase.md", "review.md", "update.md"]) expect(read(file)).toContain("tools/spec.ts join <spec>`");
    expect(linkedProcedure(read("create.md"), /^### 6\. Write$/m)).toContain("tools/spec.ts plan apply <name> --file <draft.json>`");
  });

  test("create uses phase add's Goal and Outcome lines and join's board marker", () => {
    const generated = phaseFileText({ id: "1", title: "Any", edges: {} }).split("\n");
    const label = (name: string) => generated.find((line) => line.startsWith(`**${name}:**`)) ?? "missing";
    const create = linkedProcedure(read("create.md"), /^### 6\. Write$/m);
    expect(create).toContain(`${label("Goal")}\n\n${label("Outcome")}\n`);
    expect(create).toContain(`\`\`${ON_BOARD}\`\``);
  });

  test("the manual read matches the progress stub's fetch and show commands", () => {
    const [fetch, show] = [...manualReadLine("<spec>").matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    const manual = linkedProcedure(skill, /^## Plan changes$/m);
    expect(manual).toContain(`\`${fetch}\`, then \`git show FETCH_HEAD:specs/<spec>/spec.json\``);
    expect(manual).toContain(`\`${show}\``);
  });
});
