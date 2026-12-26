import { expect, test } from "bun:test";
import { splitAtBudget } from "../context/text";
import { loadPackReferences } from "../context/references";
import { executePack, type PackInput } from "../context/packs";
import { exactPhase, selectExecutePhase } from "../context/select-phase";
import { phaseState } from "./factories";
import { parseLesson } from "../lessons/project-ledger";

const phase = phaseState({ id: "2", pointer: "phases/phase-2.md", entry: "- [ ] edit `src/one.ts`" });
const input: PackInput = {
  state: { spec: { name: "one", dir: "/nonexistent/never-read" }, hasProgress: true, phases: [phase] },
  doctor: "doctor: clean", lessons: [], relations: "none", ready: { ready: [phase], waiting: [], edgesDeclared: false },
  held: new Map(), playbooks: [],
};

test("loaded references render without consulting the spec directory", () => {
  const texts = new Map([
    ["ledger/INDEX.md", "- `gotcha-one.md` — [phase 2] — preserve identity"],
    ["code-map.md", "| `src/one.ts` | entry |"],
    ["CLAUDE.md", "# Loaded instructions"],
    ["design.md", "a".repeat(2048)],
  ]);
  const reads: string[] = [];
  const references = loadPackReferences((path) => { reads.push(path); return texts.get(path); });
  texts.clear();
  const rendered = executePack(input, phase, "chosen", references);
  expect(rendered).toContain("preserve identity");
  expect(rendered).toContain("# Loaded instructions");
  expect(rendered).toContain("Linked — design.md (2 KB)");
  expect(rendered).toContain("Missing — technical.md");
  expect(executePack(input, phase, "chosen", references)).toBe(rendered);
  expect(reads).toEqual(["ledger/INDEX.md", "code-map.md", "CLAUDE.md", "design.md", "technical.md"]);
});

test("required references and optional map have distinct recovery", () => {
  const rendered = executePack(input, phase, "chosen", loadPackReferences(() => undefined));
  expect(rendered).toContain("Missing (no ledger/INDEX.md)");
  expect(rendered).toContain("Missing — optional code-map.md");
  expect(rendered).toContain("Missing — check CLAUDE.md. Stop until available.");
  for (const name of ["design.md", "technical.md"]) expect(rendered).toContain(`Missing — ${name}. Stop until available.`);
});

test("unreadable files retain their failure and never read as empty", () => {
  const references = loadPackReferences((path) => {
    if (path === "technical.md") return "loaded";
    throw new Error("file unreadable");
  });
  const rendered = executePack(input, phase, "chosen", references);
  expect(rendered).toContain("Linked — technical.md");
  for (const file of ["design.md", "CLAUDE.md", "code-map.md", "ledger/INDEX.md"]) {
    expect(rendered).toContain(file + " (file unreadable)");
  }
});

test("guide limit distinguishes exact delivery from clipping", () => {
  const render = (length: number) => executePack(input, phase, "chosen", loadPackReferences((path) => path === "CLAUDE.md" ? "a".repeat(length) : undefined));
  expect(render(3000)).toContain("Complete — CLAUDE.md");
  expect(render(3001)).toContain("Partial — read CLAUDE.md");
});

test("phase selection preserves held-phase skipping and explicit hints without I/O", () => {
  const next = phaseState({ id: "3" });
  const selection = { ...input, ready: { ready: [phase, next], waiting: [], edgesDeclared: false }, held: new Map([["one#2", "other"]]) };
  expect(selectExecutePhase(selection)).toEqual({ ok: true, value: { phase: next, note: "first ready phase; skipped 2 (in flight: other)" } });
  expect(selectExecutePhase(selection, "phase2")).toEqual({ ok: true, value: { phase, note: 'from your hint "phase2"' } });
  expect(selectExecutePhase({ ...input, held: selection.held })).toEqual({ ok: false, reason: "Every ready phase is in flight in another session: 2 (in flight: other). Tell the user and stop." });
});

test("a worker is told to recall lessons itself, an ordinary session relies on the edit hook", () => {
  const lesson = parseLesson("/lesson.md", "lesson.md", "---\nkind: gotcha\npaths: [src/**]\n---\n# Remember this\n");
  if (!lesson) throw new Error("lesson fixture invalid");
  const references = loadPackReferences(() => undefined);
  const withLesson = { ...input, lessons: [lesson] };
  expect(executePack(withLesson, phase, "chosen", references)).toContain("the edit hook shows its rule");
  for (const lessons of [[lesson], Array.from({ length: 50 }, (_, i) => ({ ...lesson, name: `lesson-${i}.md`, title: "Remember this ".repeat(20) }))]) {
    const local = executePack({ ...withLesson, lessons, startup: "Verified placement" }, phase, "chosen", references);
    expect(local).toContain("run `lessons recall <file…>` through the verified entry before edits");
    expect(local).not.toContain("the edit hook");
    expect(local).not.toContain("spec.ts lessons recall");
  }
});

function renderLedger(ledgerIndex: string): string {
  return executePack(input, phase, "chosen", loadPackReferences((path) => path === "ledger/INDEX.md" ? ledgerIndex : undefined)).split("### Ledger")[1]?.split("### Code map")[0] ?? "";
}

test("an overflowing phase-only ledger counts the omitted phase decisions", () => {
  const rows = Array.from({ length: 100 }, (_, i) => "- `gotcha-" + i + ".md` — [phase 2] — required testing for the current phase");
  const block = renderLedger(rows.join("\n"));
  const shown = block.match(/^- `gotcha-/gm)?.length ?? 0;
  expect(shown).toBeLessThan(rows.length);
  expect(block).toContain(`${rows.length - shown} phase`);
  expect(block).toContain("ledger/INDEX.md");
  expect(block).not.toContain("more [general]");
});

test("the first oversized row blocks the tail, with one priority per live decision", () => {
  const block = renderLedger([
    "- `first.md` — [general, load-bearing] — " + "x".repeat(6001),
    "- `second.md` — [phase 2] — second",
    "- `third.md` — [general, phase 2] — third",
    "- `dead.md` — [phase 2] — old [superseded → second.md]",
    "- `past.md` — [load-bearing] — Superseded decision",
  ].join("\n"));
  expect(block).toContain("0 shown");
  expect(block).toContain("1 load-bearing, 1 phase, 1 general");
  expect(block).toContain("first.md [general, load-bearing]");
  expect(block).toContain("second.md [phase 2]");
  expect(block).not.toMatch(/no rows apply|dead.md|past.md|— second/);
});

test("exact ledger limit fits, one over and unknown decision formats require inspection", () => {
  const row = "- `keep.md` — [phase 2] — keep".padEnd(6000, "x");
  expect(renderLedger(row)).toContain("Complete");
  expect(renderLedger(row + "x")).toContain("Partial");
  const mixed = renderLedger("- [Read this](other.md) — [phase 2]\n- `keep.md` — [phase 2] — keep\n- `odd.md` — [phase 2–4]");
  expect(mixed).toContain("2 unparsed");
  expect(mixed).toContain("ledger/INDEX.md");
  expect(mixed).toContain("Linked");
  expect(renderLedger("- `else.md` — [phase 3] — else")).toContain("no rows apply");
});

test("even the omitted names have a bounded fallback for the selected phase", () => {
  const block = renderLedger(Array.from({ length: 400 }, (_, i) => "- `decision-" + i + ".md` — [phase 2] — " + "x".repeat(100)).join("\n"));
  expect(block.length).toBeLessThan(6300);
  expect(block).toMatch(/ledger\/INDEX.md.*phase 2/);
});

test("whole-row cuts include newlines and retain the unfit suffix", () => {
  const rows = ["a", "bc", "d"];
  expect(splitAtBudget(rows, 4, String)).toEqual({ shown: ["a", "bc"], omitted: ["d"] });
  expect(splitAtBudget(rows, 3, String)).toEqual({ shown: ["a"], omitted: ["bc", "d"] });
});

test("phase limits report linked supplements even when the required link falls beyond the cut", () => {
  const pointer = "phases/phase-2-work/plan.md";
  const render = (entry: string) => executePack(input, { ...phase, pointer, entry }, "chosen", loadPackReferences(() => undefined));
  const full = "x".repeat(8000);
  expect(render(full)).toContain("Complete — " + pointer);
  expect(render(full + "x")).toContain("Partial — read " + pointer);
  expect(render(full + "\nRead [rules](rules.md)")).toContain("Linked supplements — phases/phase-2-work/rules.md");
});

test("secondary paths in the file cell match alongside direct rows with their ledger pointers", () => {
  const map = [
    "| File | Why | Ledger |",
    "|---|---|---|",
    "| `src/one.ts` | primary | a.md |",
    "| `src/two.ts`, `alt/more.ts` | secondary | b.md |",
    "| `src/three.ts` | mentions `src/one.ts` | c.md |",
  ].join("\n");
  const selected = { ...phase, entry: phase.entry + " and `alt/more.ts`" };
  const render = (code: string) => executePack(input, selected, "chosen", loadPackReferences((path) => path === "code-map.md" ? code : undefined));
  const block = render(map);
  expect(block).toContain("Complete — code-map.md");
  expect(block).toContain("secondary | b.md");
  expect(block).not.toContain("c.md");
  expect(render(map + "\n| unknown | unparsed | ? |")).toContain("Partial — inspect code-map.md");
  expect(render("| `src/other.ts` | other |")).toContain("full table");
  expect(render(map + "\n- `src/one.ts` — odd format")).toContain("Partial — inspect code-map.md");
  expect(render(map + "\n- [more](alt/more.ts)")).toContain("Partial — inspect code-map.md");
  const withLinks = map + "\n## External references\n- [Guide](../guide.md)";
  expect(render(withLinks)).toContain("Complete — code-map.md");
  expect(render(withLinks + "\n## Files\n- [more](alt/more.ts)")).toContain("Partial — inspect code-map.md");
  expect(render("| File | Why |\n|---|---|")).toContain("Complete — code-map.md");
  const exact = "| `src/one.ts` | ".padEnd(2994, "x") + " | d |";
  expect(exact).toHaveLength(3000);
  expect(render(exact)).toContain("Complete — code-map.md");
  const clipped = render(exact + "x");
  expect(clipped).toContain("Partial — inspect code-map.md");
  expect(clipped).not.toContain("xxx");
});

test("exact selection requires a unique id with the original spelling", () => {
  const phase = phaseState({ id: "2a" });
  expect(exactPhase([phase], "2a")).toBe(phase);
  expect(exactPhase([phase], "2A")).toBeUndefined();
  expect(exactPhase([phase, phaseState({ id: "2A" })], "2a")).toBeUndefined();
});

test("a held design does not make setup the automatic choice", () => {
  const design = phaseState({ id: "3", work: "design", code: false });
  const setup = phaseState({ id: "4", name: "Enable", work: "setup", code: false });
  const ready = { ready: [design, setup], waiting: [], edgesDeclared: true };
  const selection = { ...input, ready, held: new Map([["one#3", "Taras"]]) };
  const pick = selectExecutePhase(selection);
  expect(pick.ok).toBeFalse();
  expect(!pick.ok && pick.reason).toContain("Taras");
  expect(!pick.ok && pick.reason).toContain("4 Enable (set up)");
  expect(selectExecutePhase({ ...selection, held: new Map() }, "next")).toMatchObject({ ok: true, value: { phase: design } });
});
