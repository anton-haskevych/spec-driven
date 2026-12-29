import { previewCrew } from "../commands/crew/preview-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import { buildRuntimeBoard } from "../board/runtime-board";
import { runtimeBoardClaim, runtimeInputs } from "./board-runtime-factories";
import { crewInHub } from "./crew-in-hub";
import { crewChoices } from "./crew-choices";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { test, expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { boardCommand } from "../commands/board";
import { listCommand } from "../commands/list";
import { crewCommand } from "../commands/crew";
import { pageCommand, systemPageDeps } from "../commands/page";
import { refresher } from "../page/refresh";
import { renderPage } from "../page/render";
import { NOW, boardInputs, specFixture } from "./board-factories";
import { withCommits } from "./committed-tree";
import { crewDepsOn, noCodex } from "./crew-fake-deps";
import { claimant, runtimeSession } from "./runtime-claim-factories";
import { stubRunner, asyncStubRunner } from "./stub-runner";
import { createTree } from "./tree";

function checkout(root: string) {
  const sha = "a".repeat(40);
  const { runner, write } = withCommits(stubRunner([
    [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }],
    [["git", "rev-parse", "--verify", "--quiet", "refs/remotes/origin/main^{commit}"], { stdout: sha }],
    [["git", "log", "-1"], { stdout: NOW.toISOString() }],
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: join(root, ".git") }],
    [["git", "rev-parse", "--show-toplevel"], { stdout: root }],
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "--no-optional-locks", "worktree", "list"], { stdout: `worktree ${root}\nHEAD ${sha}\nbranch refs/heads/main\n` }],
    [["git", "config", "user.name"], { stdout: "Anton" }],
  ]));
  write(sha, "docs/specs/alpha/CLAUDE.md", "---\nstatus: active\nfocus: must\n---\n");
  write(sha, "docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work → phases/phase-1.md\n");
  write(sha, "docs/specs/alpha/phases/phase-1.md", "## Deliverables\n- [ ] Task\n");
  return runner;
}

test("list, board, crew board, page JSON and served refresh read the same partial inventory", async () => {
  const tree = createTree();
  try {
    tree.write(".git/HEAD", "");
    tree.write("sessions/.keep", "");
    const root = realpathSync(tree.root), runner = checkout(root);
    let reads = 0;
    const codexReader = { source: claimant.source, async read() {
      reads++;
      return { sessions: [runtimeSession(claimant, { name: "alpha execute 1", cwd: root, status: "busy" })],
        coverage: [{ source: claimant.source, state: "unavailable" as const, reason: "partial scan" }] };
    } };
    const deps = { runner, asyncRunner: asyncStubRunner([[["git"], {}]]), claudeHome: root, env: {}, now: NOW, codexReader };
    const local = JSON.parse(await boardCommand(root, ["--json", "--local"], deps));
    expect(local.error).toBeUndefined();
    expect(reads).toBe(0);
    const offline = crewDepsOn(runner, { ...deps, now: () => NOW });
    Object.defineProperty(offline, "hosts", { get() { throw Error("opened worker services"); } });
    const crewLocal = await crewCommand(root, ["board", "--local", "--json"], async () => "unexpected", { deps: offline });
    expect(JSON.parse(crewLocal)).toEqual(local);
    const board = JSON.parse(await boardCommand(root, ["--json"], deps));
    expect(board.error).toBeUndefined();
    expect(board.board.lanes.focus[0].sessions).toMatchObject([{ app: "Codex", status: "busy", phase: "1" }]);
    expect(await listCommand(root, [], deps)).toContain("partial scan");
    const crew = crewDepsOn(runner, { ...deps, now: () => NOW });
    crew.hosts.codex = { ...noCodex, sessions: codexReader };
    const shown = await crewCommand(root, ["board", "--json"], async () => "unexpected", { deps: crew });
    expect(JSON.parse(shown)).toEqual(board);
    const page = { ...systemPageDeps(), ...deps, now: () => NOW };
    const json = JSON.parse(await pageCommand(root, ["--json"], page));
    expect(json.page.board).toEqual(board.board);
    expect(json.page.sessions).toMatchObject([{ app: "Codex", phase: "1", state: "writing" }]);
    const html = await pageCommand(root, ["--serve"], { ...page, serve: async (_dir, _port, _version, buildModel) => {
      const refresh = refresher({ buildModel, news: async () => "fresh", now: () => +NOW });
      await refresh.tick();
      return renderPage(refresh.current()!);
    } });
    expect(html).toContain("alpha 1 · Codex");
    expect(html).toContain("partial scan");
    expect(reads).toBe(5);
  } finally { tree.cleanup(); }
});

test("partial display leaves the crew pick, preview and targeted launch rules intact", async () => {
  const f = await crewInHub({ spec: "alpha" });
  try {
    const phase = phaseState({ edges: phaseEdges({ declared: true, pr: "A" }) });
    const alpha = specFixture("alpha", { phases: [phase], codeMapPaths: ["shared.ts"] });
    alpha.node.specBranch = { cutFrom: "a".repeat(40), shipAlone: [] };
    const other = specFixture("other", { phases: [phaseState()], codeMapPaths: ["shared.ts"] });
    const work = { spec: "other", phase: "1", workspace: "/other" };
    const board = boardInputs([alpha, other], { claims: [heldClaim("live", work)], sessions: { ok: true, value: [] }, prs: { ok: true, value: [] } });
    f.deps.observeBoard = async () => ({ ok: true, value: board });
    const preview = () => previewCrew(f.root, "alpha", f.crews, f.deps, { board });
    const picks = () => crewChoices(selectionWorld(board, NOW), { spec: "alpha" }).starts;
    const before = await preview();
    expect(before).toContain("other on shared.ts");
    expect(picks()).toEqual([]);
    const display = buildRuntimeBoard(runtimeInputs(board, { claims: [runtimeBoardClaim("unknown", work)] }), NOW);
    expect(display.lanes.ready).toMatchObject([{ spec: "alpha", safe: false, sharesWith: ["other"] }]);
    expect(display.lanes.ready[0]?.coordination).toBeUndefined();
    expect(await preview()).toBe(before);
    expect(picks()).toEqual([]);
    expect(await f.launch("execute", "alpha", "1")).toContain("overlaps other on shared.ts");
    expect(f.sent()).toBe(0);
    expect(await f.launch("execute", "alpha", "1", "--note", "Preserve their edits")).toContain("Launched:");
  } finally { f.cleanup(); }
});
