import { expect, test } from "bun:test";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { phaseDocPath, questionDocPath } from "../plan/kinds";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { pageSummary } from "../runtime/codex/page-summary";
import { sessionDocPath } from "../sessions/session-doc";
import { viewOf } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, questionDoc, sessionDoc, sourceDoc, task } from "./record-factories";

const meta = { layout: BOARD_LAYOUT }, current = { layout: RECORD_LAYOUT };
const tip = { kind: "at", sha: "a".repeat(40) } as const;

test("a local tip is never live, even with an empty queue", () => {
  const view = viewOf({ [META_PATH]: meta }, tip);
  for (const [pending, detail] of [[null, "can't be read"], [0, "Everything is sent."],
    [1, "1 change is not sent yet."], [3, "3 changes are not sent yet."]] as const) {
    const summary = pageSummary(view, pending);
    expect(summary).toMatchObject({ kind: "page-summary", live: false, tip: tip.sha, pending });
    expect(summary?.lines[0]).toContain(tip.sha + ". Publication on origin was not checked. This snapshot may be stale.");
    expect(summary?.lines[1]).toContain("Session activity, claims and PR status were not checked");
    expect(summary?.lines[1]).toContain("are not in this view");
    expect(summary?.lines[2]).toContain(detail);
    if (pending !== 0) expect(summary?.lines[2]).toContain("record status");
    expect(summary?.lines.slice(3)).toEqual(["Open questions (0)", "Unfinished cards (0)", "Joined plans (0)"]);
  }
});

test("only actionable board fields survive, without private session, author, source or handoff details", () => {
  const session = sessionDoc({ title: "private thread", who: "private editor", tree: "private path" });
  const done = phaseDoc({ tasks: [task({ done: true, doneBy: "private actor", evidence: "private proof" })],
    handoff: { by: "private writer", at: session.lastWriteAt, note: "private note" } });
  const view = viewOf({
    [META_PATH]: meta,
    ...joinedDocs("checkout", [done, phaseDoc({ id: "2" })], { ...current, owner: "private owner", focus: "must" }),
    [sessionDocPath(session.ref)]: session,
    [questionDocPath("checkout", "q1")]: questionDoc({ askedBy: "private session", recommend: "private advice" }),
    [questionDocPath("checkout", "q2")]: questionDoc({ id: "q2", question: "Already answered?",
      answer: { text: "private reply", by: "private user", at: session.lastWriteAt } }),
    [cardDocPath("c96")]: cardDoc({ title: "Keep filters", note: "private context", assignee: "private assignee" }),
    [sourceDocPath("c96", "a")]: sourceDoc({ quote: "private quote" }),
    [cardDocPath("c97")]: cardDoc({ id: "c97", status: "done", closed: { at: session.lastWriteAt, by: "private", why: "done" } }),
    [cardDocPath("c98")]: cardDoc({ id: "c98", status: "dropped", closed: { at: session.lastWriteAt, by: "private", why: "later" } }),
  }, tip);
  const summary = pageSummary(view, 1);
  expect(summary?.lines.slice(3)).toEqual([
    "Open questions (1)", 'checkout · q1 · checkout#1 · "Reset the Teachers pick each morning?"',
    "Unfinished cards (1)", 'c96 · open · "Keep filters"', "Joined plans (1)", "checkout · 1/2 phases complete · must",
  ]);
  expect(JSON.stringify(summary)).not.toContain("private");
});

test("decoded lines keep untrusted labels and quotes on one terminal-safe line per item", () => {
  const name = "board\x1b[2J\r\nname";
  const noise = "\x1b]52;c;ZmFrZQ==\x07\u009b31m\t\u007f\u0085\u2028\u2029\u202e\u2066\ud800";
  const summary = pageSummary(viewOf({
    [META_PATH]: meta, ...joinedDocs(name, [phaseDoc()], current),
    [questionDocPath(name, "q1")]: questionDoc({ about: "card:c96\x1b[H\u202e", question: 'Why "this"' + noise + "now?" }),
    [cardDocPath("c96")]: cardDoc({ title: "Check" + noise + "résumé 🌿" }),
  }, tip), 0);
  if (!summary) throw Error("missing summary");
  expect(summary.lines).toHaveLength(9);
  for (const line of summary.lines) expect(line).not.toMatch(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|ZmFrZQ/u);
  expect(summary.lines[4]).toContain('board name · q1 · card:c96 · "Why \\"this\\"');
  expect(summary.lines[4]).toContain("now?");
  expect(summary.lines[6]).toContain("résumé 🌿");
});

test("each section caps rows and long fields independently, keeping schedule order and totals", () => {
  const docs: Record<string, unknown> = { [META_PATH]: meta };
  for (let i = 1; i <= 7; i++) {
    const name = "plan-" + i + "x".repeat(200);
    Object.assign(docs, joinedDocs(name, [phaseDoc()], current));
    docs[questionDocPath(name, "q1")] = questionDoc({ about: name + "#1", question: "Choose " + '"'.repeat(1000) });
    const id = "c" + i;
    docs[cardDocPath(id)] = cardDoc({ id, priority: i > 5 ? "p0" : "p1", title: "Check " + "🌿".repeat(1000),
      ...(i === 7 && { status: "doing", due: "2026-12-15" }) });
  }
  const lines = pageSummary(viewOf(docs, tip), 0)?.lines;
  if (!lines) throw Error("missing summary");
  expect(lines).toHaveLength(24);
  expect(lines.filter(line => line === "… 2 more")).toHaveLength(3);
  expect(lines[4]).toContain('… · "Choose ');
  expect(lines[11]).toContain('c7 · doing · p0 · 2026-12-15 · "Check ');
  expect(lines.slice(11, 16).map(line => line.split(" · ")[0])).toEqual(["c7", "c6", "c1", "c2", "c3"]);
  expect(lines[18]).toContain("… · 0/1 phases complete");
  for (const line of lines) {
    expect(line.length).toBeLessThanOrEqual(320);
    expect(line.isWellFormed()).toBeTrue();
  }
});

test("unavailable, mismatched or incomplete evidence never produces an empty-looking board", () => {
  const docs = { [META_PATH]: meta, ...joinedDocs("checkout", [phaseDoc()], current) };
  expect(pageSummary(viewOf(docs, { kind: "absent" }), 0)).toBeUndefined();
  expect(pageSummary(viewOf(docs, { kind: "at", sha: "bad\nlabel" }), 0)).toBeUndefined();
  expect(pageSummary(viewOf(docs, tip), -1)).toBeUndefined();
  expect(pageSummary(viewOf({ [META_PATH]: meta, [questionDocPath("checkout", "q1")]: questionDoc() }, tip), 0)).toBeUndefined();
  for (const patch of [
    { [META_PATH]: { layout: BOARD_LAYOUT + 1 } },
    joinedDocs("checkout", [phaseDoc()], { layout: RECORD_LAYOUT - 1 }),
    { [phaseDocPath("checkout", "1")]: undefined },
    { [questionDocPath("checkout", "q2")]: questionDoc() },
    { [cardDocPath("c1")]: cardDoc() },
  ]) expect(pageSummary(viewOf({ ...docs, ...patch }, tip), 0)).toBeUndefined();
});
