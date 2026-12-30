import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { renderBrief } from "../crew/brief";
import type { CrewDeps } from "../crew/deps";
import { workerStart } from "../crew/start-request";
import { runForSession } from "../dispatch";
import type { RuntimeId } from "../runtime/sessions";
import { runClaudeCommand } from "../spec";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { ghPrViewJson } from "./pr-factories";
import { routeGh, stubRunner } from "./stub-runner";

// What a PR's babysitter is told to do, typed by a person or sent by a crew, and what its hold stops.

const root = realpathSync(join(import.meta.dir, "../../../.."));
const PROCEDURE = `<procedure file="${join(root, "skills/spec/babysit.md")}">\n${readFileSync(join(root, "skills/spec/babysit.md"), "utf8").trim()}\n</procedure>`;
const THREAD = "c0ffee12-0f75-4623-beeb-95b1e6509824", ME = "codex-" + THREAD;
const request = { subCommand: "babysit", spec: "alpha", target: "A", hold: true };

let crew: CrewInHub, codex: CrewDeps;
const { SPEC_HUB } = process.env;
beforeEach(async () => {
  crew = await crewInHub();
  process.env.SPEC_HUB = crew.hub.root;
  crew.tree.spec("alpha", { "CLAUDE.md": "# Alpha", "ledger/INDEX.md": "# Ledger", "progress.md": "- [x] Phase 1 — Cart → `phases/phase-1.md`\n", "phases/phase-1.md": "---\npr: A\n---\n- [x] total\n" });
  const gh = stubRunner([[["gh", "pr", "view"], { stdout: ghPrViewJson({ number: 7, headRefName: "feat/alpha-pr-a" }) }]]);
  codex = { ...crew.session(ME).deps, runner: routeGh(gh, crew.deps.runner) };
  Object.assign(crew.deps.hosts.codex, { isHelper: async () => ({ ok: true, value: false }) });
});
afterEach(() => { crew.cleanup(); if (SPEC_HUB === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = SPEC_HUB; });

const onCodex = (...argv: string[]) => runCodexCommand(argv, crew.root, codex, (...given) => runForSession(given[0], given[1], given[2], { ...given[3], tell: () => {} }));
const onClaude = (typed: string) => runClaudeCommand(["context", "-"], crew.root, { ...crew.deps, env: { CLAUDE_CODE_SESSION_ID: "a-person" } }, async () => typed);

function firstMessage(runtime: RuntimeId): string {
  const text = renderBrief({ overseer: "o1", spec: "alpha", target: { group: "A" }, tree: crew.root, notes: [], instructions: [] });
  return workerStart({ runtime, cwd: crew.root, title: "alpha babysit A", request, brief: { text, file: "" }, revision: "r" }).prompt;
}

test("a crew's sitter gets what a person who types the request gets, with the hold", async () => {
  const direct = await onCodex("spec", "babysit alpha A hold");
  expect(await onCodex("spec", /^Request: (.+)$/m.exec(firstMessage("codex"))![1]!)).toBe(direct);
  expect(direct).toContain('codex.ts spec "<your request, word for word>" [<revision>] -- X`');
  const claude = await onClaude("babysit alpha A hold");
  expect(await onClaude(firstMessage("claude").replace("/spec-driven:spec ", ""))).toBe(claude);
  for (const answer of [direct, claude]) {
    expect(answer.split(PROCEDURE)).toHaveLength(2);
    expect(answer).toContain("Mode: hold-for-review");
    expect(answer).not.toContain("Read [babysit.md](babysit.md) now");
  }
});

test("a saved hold wins over a request that leaves it out", async () => {
  crew.add({ workers: [{ id: "w1", project: crew.crews.project, run: crew.runs()[0]!.id, host: "codex", kind: "babysit", spec: "alpha", target: "A", title: "alpha babysit A", madeAt: crew.now(), state: "started",
    cwd: crew.root, branch: "feat/alpha-pr-a", launch: { hold: true }, sentAt: crew.now(), session: ME, thread: THREAD, turn: "turn-1" }] });
  expect(await onCodex("spec", "babysit alpha A")).toContain("Mode: hold-for-review");
  expect(await onCodex("spec", "babysit alpha A", "--", "pr", "merge", "7")).toContain("started with hold");
});
