import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REVIEWERS } from "../runtime/codex/personas";
import { runReviewPanel, type ReviewPanelPorts } from "../runtime/codex/review-panel";
import { panelFixture } from "./codex-reviewer-receipts-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

async function fixture(full = true) {
  const f = await panelFixture(tree, full);
  const { pickup, owner, author } = f.panel;
  const events: string[] = [];
  const messages = new Map<string, string>();
  const ports: ReviewPanelPorts = {
    reads: f.reads,
    async capacity() { return 5; },
    async delegate(request) {
      if (request.fork_turns !== "none" || Object.keys(request).length !== 3) throw Error("unexpected override");
      const role = request.task_name.replaceAll("_", "-");
      events.push(role);
      messages.set(role, request.message);
      await Promise.resolve();
      events.push("done " + role);
      if (role.startsWith("council-")) return {
        session: { ...owner, id: role }, turn: "turn-" + role, status: "reported", text: "Private council point",
      };
      const seat = f.seats.find((s) => s.role === role);
      if (!seat?.delegate) return { status: "missing" };
      const { session, turn } = seat.delegate;
      const rows = f.rows.get(session.id)!;
      rows[0]!.item.content = [{ type: "text", text: request.message }];
      if (!full && session.id === "b") return { session, turn, status: "failed" };
      if (!full && session.id === "c") return { session, turn, status: "empty" };
      if (!full && session.id === "d") return { session, turn, status: "timeout" };
      return { session, turn, status: "reported", text: String(rows[1]!.item.text) };
    },
    async verifyCouncilAndApply() {
      events.push("verified");
      return { ok: true, value: {
        phaseTable: "Updated phase table", graph: "checkout needs money", ledgerPaths: ["money/ledger/INDEX.md"],
        playbooks: "Round once", lessons: "Prior art only",
      } };
    },
    async synthesize() {
      events.push("synthesis");
      return { ok: true, value: f.record };
    },
  };
  return { ...f, ports, events, messages, run: () => runReviewPanel({ pickup, owner, author }, ports) };
}

test("the default council finishes before updated, independent prompts are sent together and verified", async () => {
  const f = await fixture();
  const result = await f.run();
  expect(result.ok).toBe(true);
  const council = ["council-1", "council-2", "council-3", "council-4"];
  expect(f.events).toEqual([...council, ...council.map((role) => "done " + role), "verified",
    ...REVIEWERS, ...REVIEWERS.map((role) => "done " + role), "synthesis"]);
  expect(result.batches.map((b) => b.requested)).toEqual([council, [...REVIEWERS]]);
  const { cwd, root } = f.panel.pickup;
  const policy = readFileSync(join(root, "skills/spec/review.md"), "utf8");
  const question = policy.split("\n> ")[1]!.split("\n")[0]!;
  const contract = policy.split("### Reviewer output contract")[1]!.split("```")[1]!.trim();
  for (const role of council) {
    const prompt = f.messages.get(role)!;
    expect(prompt.endsWith(join(cwd, "docs/specs/checkout") + "\n" + question)).toBe(true);
    expect(prompt).not.toContain("phase table");
  }
  for (const role of REVIEWERS) {
    const prompt = f.messages.get(role)!;
    expect(prompt).toContain(join(role === "integration-architect" ? cwd + "/.claude" : root, "agents", role + ".md"));
    for (const piece of [contract, "Updated phase table", "checkout needs money", "money/ledger/INDEX.md", "Round once"]) {
      expect(prompt).toContain(piece);
    }
    expect(prompt.includes("Prior art only")).toBe(role === "prior-art-reviewer");
    expect(prompt).not.toContain("Private council point");
    expect(prompt).not.toContain("No findings.");
    expect(prompt).not.toContain("[spec-path]");
  }
  expect(JSON.stringify(result)).not.toContain("Private council point");
});

test("selected project council sees only its own file and native specialist overrides win without model changes", async () => {
  const f = await fixture();
  const names = ["engineer.md", "teacher.md", "owner.md"];
  tree.write("docs/business/personas/README.md", names.map((name) => `- [${name}](./${name})`).join("\n"));
  for (const name of names) tree.write("docs/business/personas/" + name, "Private project instructions");
  f.ports.projectCouncil = names;
  const override = ".codex/agents/integration-architect.toml";
  tree.write(override, 'model = "other"\ndeveloper_instructions = "Review the project."');
  f.record.text = f.record.text.replace(".claude/agents/integration-architect.md", override);
  expect((await f.run()).ok).toBe(true);
  for (const [index, name] of names.entries()) {
    const message = f.messages.get("council-" + (index + 1))!;
    expect(names.filter((n) => message.includes(n))).toEqual([name]);
    expect(message).not.toContain("Private project instructions");
  }
  expect(f.messages.get("integration-architect")).toContain(override);
  expect(f.messages.get("integration-architect")).not.toContain("other");
});

test("a two-slot host reports batches and preserves partial council and specialist evidence", async () => {
  const f = await fixture(false);
  f.ports.capacity = async () => 2;
  const delegate = f.ports.delegate;
  f.ports.delegate = async (request) => request.task_name === "council_2" ? { status: "missing" } : delegate(request);
  const result = await f.run();
  expect(result.ok).toBe(true);
  expect(result.batches.map((batch) => batch.requested.length)).toEqual([2, 2, 2, 2, 1]);
  expect(result.seats.map((s) => s.status)).toEqual([
    "reported", "missing", "reported", "reported", "reported", "failed", "empty", "timeout", "missing",
  ]);
  expect(result.ok && result.value).toContainEqual({ role: "prior-art-reviewer", gap: "missing" });
});

test.each([null, 0, -1, 1.5, NaN])("capacity %s blocks remaining batches without dropping lenses or retrying", async (slots) => {
  const f = await fixture();
  let checked = false;
  f.ports.capacity = async (stage) => {
    if (stage === "council") return 4;
    if (checked) return slots;
    checked = true;
    return 2;
  };
  const result = await f.run();
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("capacity") });
  expect(result.seats.slice(4).map((s) => s.status)).toEqual(["reported", "reported", "unavailable", "unavailable", "unavailable"]);
  expect(f.events).not.toContain("synthesis");
});

test.each(["owner", "orientation", "author", "override", "library"])("invalid %s stops before delegation", async (problem) => {
  const f = await fixture();
  if (problem === "owner") f.panel.owner.id = "other";
  if (problem === "orientation") f.rows.get("owner")![0]!.item.content = [];
  if (problem === "author") f.panel.author.id = f.panel.owner.id;
  if (problem === "override") tree.write(".codex/agents/integration-architect.toml", "bad toml");
  if (problem === "library") tree.write("docs/business/personas/README.md", "Select project seats.");
  expect((await f.run()).ok).toBe(false);
  expect(f.events).toEqual([]);
});

test.each(["pending", "unanswered", "lost", "reuse", "override"])("council %s cannot lead to specialist delegation", async (problem) => {
  const f = await fixture();
  if (problem === "pending") f.ports.verifyCouncilAndApply = async () => ({ ok: false, reason: "Unanswered fork" });
  if (problem === "unanswered") f.ports.delegate = async () => ({ status: "missing" });
  if (problem === "lost") f.ports.delegate = async () => { throw Error("Private transport error"); };
  if (problem === "reuse") f.ports.delegate = async () => ({
    status: "reported", text: "Done", session: { ...f.panel.owner, id: "author-child" }, turn: "turn",
  });
  if (problem === "override") {
    const verify = f.ports.verifyCouncilAndApply;
    f.ports.verifyCouncilAndApply = async (reports) => {
      tree.write(".codex/agents/integration-architect.toml", 'developer_instructions="Changed"');
      return verify(reports);
    };
  }
  const result = await f.run();
  expect(result.ok).toBe(false);
  expect(JSON.stringify(result)).not.toContain("Private transport error");
  expect(f.messages.has(REVIEWERS[0])).toBe(false);
});

test("a changed reviewer during delegation blocks council corrections", async () => {
  const f = await fixture();
  const delegate = f.ports.delegate;
  f.ports.delegate = async (request) => {
    const result = await delegate(request);
    f.panel.owner.id = "other";
    return result;
  };
  expect((await f.run()).ok).toBe(false);
  expect(f.events).not.toContain("verified");
});

test.each(["prompt", "record", "repeat"])("rejects specialist %s mismatch", async (problem) => {
  const f = await fixture();
  const delegate = f.ports.delegate;
  f.ports.delegate = async (request) => {
    const reply = await delegate(request);
    if (request.task_name === "principal_engineer" && reply.status === "reported") {
      if (problem === "prompt") f.rows.get("a")![0]!.item.content = [{ type: "text", text: "different" }];
      if (problem === "repeat") return { ...reply, session: { ...reply.session, id: "council-1" } };
    }
    return reply;
  };
  if (problem === "record") f.record.text = f.record.text.replace("| rethink |", "| sound |");
  expect((await f.run()).ok).toBe(false);
});
