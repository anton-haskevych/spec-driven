import { describe, expect, test } from "bun:test";
import { hasEvidence } from "../core/checkbox";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SUB_COMMANDS } from "../context/request";
import { parseFrontmatter, stringField } from "../core/frontmatter";
import { SHIP_MODES } from "../core/spec-meta";
import { PHASE_ACTIONS } from "../commands/phase";
import { manualReadLine } from "../plan/banner";
import { ON_BOARD, phaseFileText } from "../phases/template";

const SKILL_DIR = join(import.meta.dir, "..", "..");

describe("sub-command wiring", () => {
  const skill = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
  const expected = [...SUB_COMMANDS].sort();
  const tokens = (text: string) => [...text.matchAll(/`([a-z-]+)`/g)].map((match) => match[1] ?? "").sort();

  test("SKILL.md's sub-command set, dispatch table and argument-hint match the tools' set", () => {
    const setLine = /\*\*Sub-command set:\*\*(.*)/.exec(skill)?.[1] ?? "";
    const dispatch = skill.slice(skill.indexOf("**Dispatch:**"), skill.indexOf("## Session lifecycle"));
    const tableRows = [...dispatch.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1] ?? "").sort();
    const parsed = parseFrontmatter(skill);
    const hint = parsed.kind === "ok" ? stringField(parsed.data, "argument-hint") ?? "" : "";
    expect(tokens(setLine)).toEqual(expected);
    expect(tableRows).toEqual(expected);
    expect(hint.split(" ")[0]?.split("|").sort()).toEqual(expected);
  });

  test("each sub-command has a thin skill that only routes to the main skill", () => {
    const thin = readdirSync(join(SKILL_DIR, "..")).filter((name) => name.startsWith("spec-")).sort();
    expect(thin).toEqual(expected.map((command) => `spec-${command}`));
    for (const command of expected) {
      const parsed = parseFrontmatter(readFileSync(join(SKILL_DIR, "..", `spec-${command}`, "SKILL.md"), "utf8"));
      if (parsed.kind !== "ok") throw new Error(`spec-${command}/SKILL.md frontmatter does not parse`);
      expect(parsed.data.name).toBe(`spec-${command}`);
      expect(parsed.data["disable-model-invocation"]).toBe(true);
      expect(parsed.data.hooks).toBeUndefined();
      expect(parsed.body).toContain(`\`spec-driven:spec\` with args \`${command} $ARGUMENTS\``);
      expect(parsed.body).toContain("../spec/SKILL.md");
      const native = parsed.body.split("In Codex")[1];
      expect(native).toContain("--skill");
      expect(native).toContain("--request");
      expect(native).not.toContain("$ARGUMENTS");
    }
  });
});

describe("ship mode wiring", () => {
  const section = (file: string, from: string, to: string) => {
    const text = readFileSync(join(SKILL_DIR, file), "utf8");
    return text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
  };

  test("the PR moment reads every ship mode before it asks: execute §10, handoff §4 and babysit", () => {
    const readers = [
      section("execute.md", "## 10. The PR gate", "**Checking on a PR.**"),
      section("handoff.md", "## 4. Signal completion", "Do not ask other follow-up questions"),
      section("babysit.md", "**Mode**", "## How to run the commands"),
    ];
    for (const text of readers) for (const mode of SHIP_MODES) expect(text).toContain(`\`ship: ${mode}\``);
    for (const text of readers) expect(text).toContain("`pr.ship`");
  });
});

describe("stale spec wiring", () => {
  const read = (name: string) => readFileSync(join(SKILL_DIR, name), "utf8");

  test("execute and resume turn the pack's Stale line into a review proposal; review clears the flag", () => {
    for (const name of ["execute.md", "resume.md"]) {
      expect(read(name)).toContain("`Stale: <text>`");
      expect(read(name)).toContain("`/spec review <spec>`");
    }
    expect(read("review.md")).toContain("delete the `stale:` line");
  });

  test("SKILL.md documents both lifecycle notes and list.md the stale filter", () => {
    for (const note of ["`stale:", "`dropped:"]) expect(read("SKILL.md")).toContain(note);
    expect(read("list.md")).toContain("`stale` keeps specs carrying `stale:`");
  });
});

describe("phase template wiring", () => {
  test("create.md's phase template carries the same Goal and Outcome lines as phase add's", () => {
    const generated = phaseFileText({ id: "1", title: "Any", edges: {} }).split("\n");
    const label = (name: string) => generated.find((line) => line.startsWith(`**${name}:**`)) ?? "missing";
    const create = readFileSync(join(SKILL_DIR, "create.md"), "utf8");
    expect(create).toContain(`${label("Goal")}\n\n${label("Outcome")}\n`);
  });
});

describe("next sessions wiring", () => {
  const read = (path: string) => readFileSync(join(SKILL_DIR, path), "utf8");
  const nextSessions = () => {
    const skill = read("SKILL.md");
    return skill.slice(skill.indexOf("## Next sessions"), skill.indexOf("Without Bun, skip the block."));
  };

  test("the block names the row fields, ends with the reply line and launches each row's own sub-command", () => {
    const block = nextSessions();
    for (const field of ["`spec`", "`phase`", "`title`", "`next`", "`target`", "`treeBusy`"]) expect(block).toContain(field);
    expect(block).toContain("Reply with row numbers to launch.");
    expect(block).toContain("launch <row.next> <spec> [<phase>]");
    expect(block).toContain("most recent numbered list");
    expect(block).toContain("print it again and wait");
    expect(block).toContain("never share a message");
  });

  test("list and handoff point at the reply rule instead of restating it", () => {
    for (const mode of ["list.md", "handoff.md"]) {
      expect(read(mode)).toContain("SKILL.md → *Next sessions* step 3");
      expect(read(mode)).not.toContain("launch execute <spec> <phase>` per row");
    }
  });

  test("prep writes the spec in the same session, never a new one", () => {
    expect(read("prep.md")).toContain("**Prep and create are one session.**");
    expect(read("SKILL.md")).toContain("**Prep and create are one session.**");
    expect(read("SKILL.md")).toContain("A prep session never lists its own spec's `create` row");
    expect(read("SKILL.md")).toContain("**A spec the user asks for is prepped and written here.**");
  });

  test("create ends with its own review at row 1 and asks nothing", () => {
    const create = read("create.md");
    expect(create).toContain("with this spec's review at 1");
    expect(create).toContain("launch review <spec>");
    expect(create).not.toContain("Confirm the user is happy");
  });

  test("prep and execution use bundled Explore Waves with distinct scopes before preflight", () => {
    const execute = read("execute.md");
    const recon = execute.slice(execute.indexOf("## 2. Recon"), execute.indexOf("## 3. Preflight"));
    const prep = read("prep.md").split("## Stage 1")[0] ?? "";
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

  test("execute applies preflight's defaults, stops on its forks and applies the top ready row", () => {
    const execute = read("execute.md");
    expect(execute).toContain("Then its *Defaults applied* and *Forks for you*.");
    expect(execute).toContain("take its top row");
    expect(execute).not.toContain("offer the top row");
    const preflight = readFileSync(join(SKILL_DIR, "..", "phase-preflight", "SKILL.md"), "utf8");
    expect(preflight).toContain("## Defaults applied");
    expect(preflight).toContain("## Forks for you");
    expect(preflight).not.toContain("## Decisions for you");
  });

  test("execute runs the persona council's code mode after preflight, before the chunk goal", () => {
    const execute = read("execute.md");
    const preflight = execute.indexOf("## 3. Preflight the plan");
    const council = execute.indexOf("**Then the persona council.**");
    const goal = execute.indexOf("## 4. State the chunk goal");
    expect(preflight).toBeGreaterThan(-1);
    expect(council).toBeGreaterThan(preflight);
    expect(goal).toBeGreaterThan(council);
    expect(execute).toContain("as `spec-driven:persona-council` with args `code ");
    const councilDir = join(SKILL_DIR, "..", "persona-council");
    expect(readFileSync(join(councilDir, "SKILL.md"), "utf8")).toContain("references/code.md");
    const code = readFileSync(join(councilDir, "references", "code.md"), "utf8");
    expect(code).toContain("-council-plan.md");
    expect(code).toContain("## Forks for you");
  });
});

describe("reports wiring", () => {
  const read = (path: string) => readFileSync(join(SKILL_DIR, path), "utf8");
  const section = (heading: string) => {
    const skill = read("SKILL.md");
    const start = skill.indexOf(heading);
    return start < 0 ? "" : skill.slice(start, skill.indexOf("\n## ", start + 1));
  };

  test("SKILL.md *Reports* names the three header lines and builds Impact from the Outcome line", () => {
    const reports = section("## Reports");
    for (const label of ["Impact:", "On merge:", "Left:"]) expect(reports).toContain(label);
    expect(reports).toContain("**Outcome** line");
  });

  test.each(["execute.md", "handoff.md", "update.md", "review.md"])("%s opens its report with SKILL.md → *Reports*", (mode) => {
    expect(read(mode)).toContain("SKILL.md → *Reports*");
  });

  test("SKILL.md *Say if wrong* is the one rule for defaults vs forks; review and preflight point at it", () => {
    const sayIfWrong = section("## Say if wrong");
    expect(sayIfWrong).toContain("`Say if wrong:`");
    expect(sayIfWrong).toContain("moves scope between specs");
    const review = read("review.md");
    expect(review).toContain("SKILL.md → *Say if wrong*");
    expect(review).not.toContain("mechanism-level choices where either option satisfies");
    const preflight = readFileSync(join(SKILL_DIR, "..", "phase-preflight", "SKILL.md"), "utf8");
    expect(preflight).toContain("../spec/SKILL.md` → *Say if wrong*");
  });

  test("update takes the phase this tree's claim names instead of asking", () => {
    const update = read("update.md");
    expect(update).toContain("claim list");
    expect(update).not.toContain("ask the user which phase");
  });
});

describe("self-approved gate wiring", () => {
  test("the evidence execute.md gives a self-approving worker is evidence phase tick accepts", () => {
    const execute = readFileSync(join(SKILL_DIR, "execute.md"), "utf8");
    const evidence = /--evidence "(self-approved per [^"]+)"/.exec(execute)?.[1];
    expect(evidence).toContain("crew.self-approve");
    expect(hasEvidence((evidence ?? "").replace("<YYYY-MM-DD>", "2026-10-13"))).toBe(true);
  });
});

describe("plan changes wiring", () => {
  const read = (file: string) => readFileSync(join(SKILL_DIR, file), "utf8");
  const section = (text: string, heading: string) => text.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";

  test("SKILL.md *Plan changes* gives a command for every phase action", () => {
    const planChanges = section(read("SKILL.md"), "Plan changes");
    for (const action of PHASE_ACTIONS) expect(planChanges).toContain(`\`phase ${action}`);
  });

  test("the modes that change a plan join first; handoff tidies; create applies a plan on the board", () => {
    for (const file of ["execute.md", "review.md", "update.md"]) expect(read(file)).toContain("tools/spec.ts join <spec>`");
    expect(read("handoff.md")).toContain("tools/spec.ts join <spec-name> --tidy`");
    expect(read("create.md")).toContain("tools/spec.ts plan apply <name> --file <draft.json>`");
  });

  test("create.md's on-board phase file says what join and tidy write", () => {
    expect(read("create.md")).toContain(`\`\`${ON_BOARD}\`\``);
  });

  test("SKILL.md's manual read is the one the stub progress.md prints", () => {
    const [fetch, show] = [...manualReadLine("<spec>").matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    expect(read("SKILL.md")).toContain(`\`${fetch}\`, then \`git show FETCH_HEAD:specs/<spec>/spec.json\``);
    expect(read("SKILL.md")).toContain(`\`${show}\``);
  });
});
