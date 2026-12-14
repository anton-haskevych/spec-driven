import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { cardDocPath } from "../cards/paths";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { serializeDoc } from "../record/document";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { runPairedPage } from "../runtime/codex/paired-page";
import type { SessionReader } from "../runtime/read-sessions";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { cardDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";

export async function pairedPageCases(repo: TestRepo, runner: Runner, asyncRunner: AsyncRunner) {
  const { cwd, common, caller, refs, activity, claudeRoot, handoff } = pairedFixture(repo, runner);
  const port = gitRecordPort(gitAt(cwd, runner));
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") throw Error("missing board");
  const card = cardDoc({ id: "c43", title: "Published card", coveredBy: ["alpha"] });
  const commit = port.commit(tip, [{ path: cardDocPath(card.id), text: serializeDoc(card) }], "add card");
  if (!commit.ok || port.push(commit.value, tip).kind !== "pushed") throw Error("missing card");
  const claude = await caller("claude");
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const installed: typeof runPairedPage = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-page.ts"))).runPairedPage;
  const queue = outboxDir(common);
  queueIntent(queue, { command: "field", session: "pending", args: { spec: "alpha", key: "owner", value: "Pending" } }, new Date());
  const pending = listOutbox(queue);
  const before = repo.git("ls-remote", "origin");
  let missing = "";
  let observations = 0;
  let changed = false;
  const readers: SessionReader[] = Object.values(refs).map(ref => ({
    source: ref.source, async read() {
      observations++;
      if (changed) activity.codex = "resumed";
      const { source } = ref;
      if (missing === source.runtime) return { sessions: [], coverage: [{ source, state: "unavailable", reason: "offline" }] };
      return { sessions: [runtimeSession(ref, { cwd })], coverage: [{ source, state: "complete" }] };
    },
  }));
  const calls: string[] = [];
  const gh = cannedGh(asyncRunner, [[["gh"], { stdout: "[]" }]]);
  function page(actor: typeof claude, entry: typeof runPairedPage) {
    const deps = { ...actor.deps, readers, runner: { run(argv, options) {
      calls.push(argv.join(" "));
      return runner.run(argv, options);
    } } satisfies Runner, asyncRunner: { run(argv, options) {
      calls.push(argv.join(" "));
      return gh.run(argv, options);
    } } satisfies AsyncRunner };
    return (args: string[]) => entry(actor.selection, args, deps);
  }
  const fromClaude = page(claude, installed);
  const fromCodex = page(codex, runPairedPage);
  for (const run of [fromClaude, fromCodex]) {
    const html = await run([]);
    if (!html.ok) throw Error(html.reason);
    expect(html.value).toContain("Published base · origin/main");
    expect(html.value).toContain("Published card");
    expect(html.value).toContain("1 pending board change");
    expect(html.value).not.toMatch(/<script|<form|EventSource|Copy for Claude/);
    const live = await run(["--json", card.id]);
    if (!live.ok) throw Error(live.reason);
    expect(JSON.parse(live.value)).toMatchObject({ card: { id: card.id }, snapshot: {
      record: "published", tip: commit.value, coverage: "complete", readOnly: true,
    } });
    const reads = observations;
    const index = calls.length;
    const local = await run(["--local", "--json"]);
    if (!local.ok) throw Error(local.reason);
    expect(JSON.parse(local.value)).toMatchObject({
      page: { sessions: [], tip: commit.value },
      snapshot: { base: { mode: "local" }, coverage: "skipped", record: "cached", cached: true },
    });
    expect(observations).toBe(reads);
    expect(calls.slice(index).filter(cmd => /\b(fetch|ls-remote|gh)\b/.test(cmd))).toEqual([]);
  }
  missing = "claude";
  const partial = await fromCodex(["--json"]);
  if (!partial.ok) throw Error(partial.reason);
  expect(JSON.parse(partial.value)).toMatchObject({ snapshot: { coverage: "partial" } });
  expect(partial.value).toContain("Partial session coverage");
  expect((await fromClaude([])).ok).toBeFalse();
  missing = "";
  expect((await fromCodex(["--serve"])).ok).toBeFalse();
  changed = true;
  expect((await fromCodex([])).ok).toBeFalse();
  activity.selected = handoff;
  expect((await fromCodex(["--local", "--json"])).ok).toBeFalse();
  expect(calls.filter(cmd => /^git (?:--\S+ )*(push|commit|merge|checkout|switch)( |$)/.test(cmd))).toEqual([]);
  expect(listOutbox(queue)).toEqual(pending);
  expect(repo.git("ls-remote", "origin")).toBe(before);
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(existsSync(join(common, "spec-board/page"))).toBeFalse();
}
