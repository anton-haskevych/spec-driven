import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkLedgerEntry, checkLedgerIndex, checkSupersededRows, liveSuccessor } from "../doctor/ledger";
import { checkIndentedPhaseLines, checkInFlight, checkPhases } from "../doctor/phases";
import { runDoctor } from "../doctor/run";
import { checkSpecMeta } from "../doctor/spec-meta";
import { phaseLine } from "./factories";
import { FILES_ONLY } from "../plan/read-plans";

const STATUSES = ["active", "done", "good-enough"];
const noEntries = () => false;

describe("checkSpecMeta", () => {
  test("rejects a status the project taxonomy does not allow", () => {
    const text = "---\nstatus: draft\ncreated: a\nupdated: b\n---\n# x";
    const [issue] = checkSpecMeta("CLAUDE.md", text, STATUSES);
    expect(issue?.severity).toBe("error");
    expect(issue?.problem).toContain('status "draft" is not allowed');
  });

  test("accepts an allowed status and ignores legacy files without frontmatter", () => {
    expect(checkSpecMeta("CLAUDE.md", "---\nstatus: active\ncreated: a\nupdated: b\n---\n", STATUSES)).toEqual([]);
    expect(checkSpecMeta("CLAUDE.md", "# legacy spec", STATUSES)).toEqual([]);
  });

  test("rejects a priority or due it cannot read", () => {
    const text = "---\nstatus: active\ncreated: a\nupdated: b\npriority: high\ndue: 2026-13-01\n---\n";
    expect(checkSpecMeta("CLAUDE.md", text, STATUSES).map((i) => i.problem)).toEqual([
      'priority "high" is not one of p0, p1, p2, p3',
      'due "2026-13-01" is not a date; use YYYY-MM-DD',
    ]);
  });

  test("rejects a focus or owner it cannot read", () => {
    const text = "---\nstatus: active\ncreated: a\nupdated: b\nfocus: soon\nowner: [a, b]\n---\n";
    expect(checkSpecMeta("CLAUDE.md", text, STATUSES).map((i) => `${i.severity}: ${i.problem}`)).toEqual([
      'error: focus "soon" is not one of must, should, could',
      'error: owner ["a","b"] is not a name',
    ]);
  });

  test("warns about a 2.37.0 numeric focus and accepts a band", () => {
    const meta = (focus: string) => `---\nstatus: active\ncreated: a\nupdated: b\nfocus: ${focus}\n---\n`;
    expect(checkSpecMeta("CLAUDE.md", meta("20"), STATUSES).map((i) => `${i.severity}: ${i.problem}`)).toEqual([
      "warning: focus 20 is a 2.37.0 rank; use must, should or could",
    ]);
    expect(checkSpecMeta("CLAUDE.md", meta("must"), STATUSES)).toEqual([]);
  });

  test("rejects a ship mode it does not know and accepts the two it does", () => {
    const meta = (ship: string) => `---\nstatus: active\ncreated: a\nupdated: b\nship: ${ship}\n---\n`;
    expect(checkSpecMeta("CLAUDE.md", meta("merge"), STATUSES).map((i) => `${i.severity}: ${i.problem}`)).toEqual(['error: ship "merge" is not one of auto, hold-for-review']);
    expect(checkSpecMeta("CLAUDE.md", meta("auto"), STATUSES)).toEqual([]);
    expect(checkSpecMeta("CLAUDE.md", meta("hold-for-review"), STATUSES)).toEqual([]);
  });

  test("reports unparseable YAML as an error", () => {
    const [issue] = checkSpecMeta("CLAUDE.md", "---\nstatus: [active\n---\n", STATUSES);
    expect(issue?.severity).toBe("error");
  });
});

describe("checkLedgerEntry", () => {
  test("requires kind and applies-to", () => {
    const problems = checkLedgerEntry("e.md", "---\ncreated: a\n---\nbody", noEntries).map((i) => i.problem);
    expect(problems).toEqual(["frontmatter has no kind", "frontmatter has no applies-to"]);
  });

  test("flags a superseded-by target that does not exist, but not 'none'", () => {
    const base = "---\nkind: gotcha\napplies-to: [general]\ncreated: a\n";
    expect(checkLedgerEntry("e.md", `${base}superseded-by: gone.md\n---\n`, noEntries)).toHaveLength(1);
    expect(checkLedgerEntry("e.md", `${base}superseded-by: none\n---\n`, noEntries)).toEqual([]);
  });
});

describe("checkLedgerIndex", () => {
  test("reports rows without files and files without rows, ignoring mid-row mentions", () => {
    const index = "## Gotchas\n- `gotcha-a.md` — [general] — see `code-quality.md`\n- `gotcha-gone.md` — x\n";
    const problems = checkLedgerIndex("INDEX.md", index, ["gotcha-a.md", "gotcha-b.md"]).map((i) => i.problem);
    expect(problems).toEqual(["lists gotcha-gone.md, which does not exist", "has no row for gotcha-b.md"]);
  });

  test("warns about a row listed twice, the trace a union merge leaves", () => {
    const index = "- `gotcha-a.md` — [general] — old\n- `gotcha-a.md` — [general] — edited\n";
    expect(checkLedgerIndex("INDEX.md", index, ["gotcha-a.md"])).toEqual([
      { file: "INDEX.md", severity: "warning", problem: "lists gotcha-a.md 2 times; keep one row" },
    ]);
  });

  test("checks pointer rows against the repo, and never counts them as local entries", () => {
    const index =
      "- `docs/specs/_ledger/gotcha-here.md` — [general] — x\n- `docs/specs/_ledger/gotcha-gone.md` — [general] — y\n- `other-spec/ledger/gotcha-z.md` — [phase 2] — another spec's entry, not checked\n";
    const exists = (path: string) => path === "docs/specs/_ledger/gotcha-here.md";
    expect(checkLedgerIndex("INDEX.md", index, [], exists).map((issue) => [issue.severity, issue.problem])).toEqual([
      ["error", "points at docs/specs/_ledger/gotcha-gone.md, which does not exist"],
    ]);
    expect(checkLedgerIndex("INDEX.md", index, [])).toEqual([]);
  });
});

describe("liveSuccessor", () => {
  const entry = (successor: string) => `---\nkind: decision\napplies-to: [general]\nsuperseded-by: ${successor}\n---\n`;

  test("names the successor, a cross-spec path included", () => {
    expect(liveSuccessor(entry("decision-b.md"))).toBe("decision-b.md");
    expect(liveSuccessor(entry("../../other/ledger/decision-c.md"))).toBe("../../other/ledger/decision-c.md");
  });

  test.each(["none", "null", "-"])("reads superseded-by: %s as live", (value) => {
    expect(liveSuccessor(entry(value))).toBeUndefined();
  });

  test("an entry with no superseded-by, or no frontmatter, is live", () => {
    expect(liveSuccessor("---\nkind: gotcha\n---\n")).toBeUndefined();
    expect(liveSuccessor("# no frontmatter\n")).toBeUndefined();
  });
});

describe("checkSupersededRows", () => {
  const check = (index: string, successors: Record<string, string | undefined>) =>
    checkSupersededRows("INDEX.md", index, new Map(Object.entries(successors))).map((issue) => [issue.severity, issue.problem]);

  test("is silent when rows and entries agree", () => {
    const index = "- `decision-a.md` — [phase 2] — old [superseded → decision-b.md]\n- `decision-b.md` — [phase 3] — new\n";
    expect(check(index, { "decision-a.md": "decision-b.md", "decision-b.md": undefined })).toEqual([]);
  });

  test("warns when an entry is superseded but its row still reads live, naming the marker to add", () => {
    expect(check("- `decision-a.md` — [phase 2] — old\n", { "decision-a.md": "decision-b.md" })).toEqual([
      ["warning", "decision-a.md has superseded-by: decision-b.md but its row reads live; end the row with [superseded → decision-b.md]"],
    ]);
  });

  test("warns when a row reads superseded but its entry is live, superseded-by: none included", () => {
    const index = "- `decision-a.md` — [phase 2] — old [superseded → decision-b.md]\n";
    const warning = "row for decision-a.md reads superseded but the entry is live; set its superseded-by: or take the word out of the row (packs hide any row that says superseded)";
    expect(check(index, { "decision-a.md": undefined })).toEqual([["warning", warning]]);
  });

  test("a live entry whose summary merely mentions the word is hidden from packs, so it warns too", () => {
    expect(check("- `gotcha-a.md` — [general] — replaces the superseded retry rule\n", { "gotcha-a.md": undefined })).toHaveLength(1);
  });

  test("runDoctor reads each entry's superseded-by: against its row", () => {
    const dir = mkdtempSync(join(tmpdir(), "doctor-superseded-"));
    mkdirSync(join(dir, "ledger"));
    const entry = (successor: string) => `---\nkind: decision\napplies-to: [general]\ncreated: a\nsuperseded-by: ${successor}\n---\n`;
    writeFileSync(join(dir, "ledger/decision-a.md"), entry("decision-b.md"));
    writeFileSync(join(dir, "ledger/decision-b.md"), entry("none"));
    writeFileSync(join(dir, "ledger/INDEX.md"), "- `decision-a.md` — [general] — old\n- `decision-b.md` — [general] — new\n");
    const context = { projectDir: dir, statuses: STATUSES, nodes: new Map(), today: "2026-11-28", playbooks: new Set<string>(), plans: FILES_ONLY };
    const flagged = runDoctor({ name: "one", dir }, context).filter((issue) => issue.problem.includes("superseded"));
    expect(flagged.map((issue) => issue.problem)).toEqual([expect.stringContaining("decision-a.md has superseded-by: decision-b.md")]);
    rmSync(dir, { recursive: true, force: true });
  });

  test("ignores rows with no local entry: pointer rows and missing files are checkLedgerIndex's", () => {
    const index = "- `docs/specs/_ledger/gotcha-x.md` — [general] — superseded upstream\n- `gotcha-gone.md` — [general] — x\n";
    expect(check(index, {})).toEqual([]);
  });
});

describe("checkPhases", () => {
  const phases = [
    phaseLine({ done: true, title: "Phase 1 — Schema", pointer: "phases/phase-1.md" }),
    phaseLine({ title: "Phase 2 — Runner", pointer: "phases/phase-2.md" }),
    phaseLine({ title: "Phase 3 — Missing", pointer: "phases/phase-3.md" }),
  ];
  const entries: Record<string, string> = {
    "phases/phase-1.md": "- [x] a\n- [ ] b",
    "phases/phase-2.md": "- [x] a\n- [x] b",
  };

  test("finds ticked phases with open items, finished phases left open, and missing entries", () => {
    const issues = checkPhases("progress.md", phases, (pointer) => entries[pointer]);
    expect(issues.map((i) => i.problem)).toEqual([
      '"Phase 1 — Schema" is ticked but 1 sub-items in phases/phase-1.md are not',
      '"Phase 2 — Runner" has every sub-item ticked in phases/phase-2.md; tick the phase',
      '"Phase 3 — Missing" points at phases/phase-3.md, which does not exist',
    ]);
  });

  test("counts the Deliverables section only, as tick and the board do", () => {
    const entry = "## Deliverables\n- [x] a\n\n## Verification\n- [ ] smoke test\n";
    const ticked = [phaseLine({ done: true, title: "Phase 1 — Schema", pointer: "phases/phase-1.md" })];
    const open = [phaseLine({ title: "Phase 1 — Schema", pointer: "phases/phase-1.md" })];
    expect(checkPhases("progress.md", ticked, () => entry)).toEqual([]);
    expect(checkPhases("progress.md", open, () => entry).map((i) => i.problem)).toEqual([
      '"Phase 1 — Schema" has every sub-item ticked in phases/phase-1.md; tick the phase',
    ]);
  });
});

describe("checkInFlight", () => {
  test("warns only when notes remain after every phase is done", () => {
    expect(checkInFlight("in-flight.md", "# In flight\n\nhalf-wired thing", true)).toHaveLength(1);
    expect(checkInFlight("in-flight.md", "# In flight\n", true)).toEqual([]);
    expect(checkInFlight("in-flight.md", "# In-flight state\n\n*No pending work — clean boundary reached 2026-10-01.*\n", true)).toEqual([]);
    expect(checkInFlight("in-flight.md", "# In flight\n\nnotes", false)).toEqual([]);
  });

  test("checks every per-phase file and the legacy file once every phase is done", () => {
    const dir = mkdtempSync(join(tmpdir(), "doctor-in-flight-"));
    const write = (path: string, text: string) => {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    write("progress.md", "- [x] Phase 1 — One → `phases/phase-1.md`\n");
    write("phases/phase-1.md", "- [x] a\n");
    write("in-flight/phase-1.md", "# In flight\n\nawaiting deploy\n");
    write("in-flight.md", "# In flight\n\nold note\n");
    const context = { projectDir: dir, statuses: STATUSES, nodes: new Map(), today: "2026-10-12", playbooks: new Set<string>(), plans: FILES_ONLY };
    const flagged = runDoctor({ name: "one", dir }, context).filter((issue) => issue.problem.includes("pending notes"));
    expect(flagged.map((issue) => issue.file)).toEqual([join(dir, "in-flight/phase-1.md"), join(dir, "in-flight.md")]);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("checkIndentedPhaseLines", () => {
  test("warns about a nested phase line that parsePhaseLines drops, and nothing else", () => {
    const progress = [
      "- [ ] Phase 1 — One → `phases/p1.md`",
      "  - [ ] Phase 1a — Sub → `phases/p1a.md`",
      "  - [ ] see `phases/p1/fixtures.md`",
      "",
    ].join("\n");
    expect(checkIndentedPhaseLines("progress.md", progress)).toEqual([
      {
        file: "progress.md",
        severity: "warning",
        problem: "indented phase line is invisible to the tools: Phase 1a — Sub → phases/p1a.md",
      },
    ]);
  });
});
