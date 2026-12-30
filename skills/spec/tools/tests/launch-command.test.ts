import { afterEach, describe, expect, test } from "bun:test";
import { launchCommand, systemLaunchDeps } from "../commands/launch";
import type { CrewDeps } from "../crew/deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import type { Placement } from "../trees/place";
import type { StartOutcome, StartLookup, StartRequest, WorkerHost } from "../runtime/worker-host";
import { noCodex } from "./crew-fake-deps";
import { stubRunner } from "./stub-runner";

// Every start asks git whether a release holds the spec. Anything else would open a session.
const started = ({ calls }: ReturnType<typeof stubRunner>) => calls.filter(([program]) => program !== "git");

describe("launchCommand", () => {
  const added: Placement = { kind: "added", path: "/trees/spec-board-pr-b", branch: "feat/spec-board-pr-b", how: "created", setup: { copied: [] } };

  test("execute with a phase places the tree, then launches in it", async () => {
    const runner = stubRunner([]);
    const places: string[] = [];
    const report = await launchCommand("/work/repo", ["execute", "spec-board", "phase-6"], { place: async (spec, phase) => {
      places.push(`${spec} ${phase}`);
      return { ok: true, value: added };
    }, env: {}, runner });
    expect(places).toEqual(["spec-board 6"]);
    expect(report).toBe([
      "Tree: /trees/spec-board-pr-b · feat/spec-board-pr-b · new branch from origin",
      "launch: run this in a new terminal: cd '/trees/spec-board-pr-b' && claude -n 'spec-board execute 6' '/spec-driven:spec execute spec-board 6'",
    ].join("\n"));
  });

  test("a busy tree is reported and nothing launches", async () => {
    const runner = stubRunner([]);
    const report = await launchCommand("/w", ["execute", "spec-board", "6"], { place: async () => ({
      ok: true,
      value: { kind: "busy", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b", holder: "after spec-board 5b (s-1)" },
    }), env: { TERM_PROGRAM: "iTerm.app" }, runner });
    expect(report).toBe("launch: /trees/spec-board-pr-b is busy, after spec-board 5b (s-1); not launched");
    expect(started(runner)).toEqual([]);
  });

  test("babysit places the PR group's existing tree, then launches in it", async () => {
    const places: unknown[] = [];
    const report = await launchCommand("/w", ["babysit", "spec-board", "B"], { place: async (spec, phase, options) => {
      places.push([spec, phase, options]);
      return { ok: true, value: { kind: "found", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b" } };
    }, env: {}, runner: stubRunner([]) });
    expect(places).toEqual([["spec-board", "pr-B", { existingOnly: true }]]);
    expect(report).toBe([
      "Tree: /trees/spec-board-pr-b · feat/spec-board-pr-b · existing",
      "launch: run this in a new terminal: cd '/trees/spec-board-pr-b' && claude -n 'spec-board babysit B' '/spec-driven:spec babysit spec-board B'",
    ].join("\n"));
  });

  test("a hand launch of execute is never gated by owner", async () => {
    const places: unknown[] = [];
    await launchCommand("/w", ["execute", "spec-board", "6"], { place: async (spec, phase, options) => {
      places.push([spec, phase, options]);
      return { ok: true, value: { kind: "found", branch: "feat/spec-board-pr-b", path: "/trees/spec-board-pr-b" } };
    }, env: {}, runner: stubRunner([]) });
    expect(places).toEqual([["spec-board", "6", {}]]);
  });

  test("babysit with no tree for the group launches nothing", async () => {
    const report = await launchCommand("/w", ["babysit", "spec-board", "B"], { place: async () => ({ ok: false, reason: "no tree for feat/spec-board-pr-b" }), env: {}, runner: stubRunner([]) });
    expect(report).toBe("launch: no tree for feat/spec-board-pr-b");
  });

  test("bad arguments never place a tree; without a phase it launches where it is", async () => {
    const place = async () => { throw new Error("must not place"); };
    expect(await launchCommand("/w", ["execute", "spec-board", "six"], { place, env: {}, runner: stubRunner([]) })).toBe("launch: not a phase id: six");
    expect(await launchCommand("/w", ["prep", "gift-cards"], { place, env: {}, runner: stubRunner([]) })).toStartWith("launch: run this in a new terminal: cd '/w' && ");
  });

  test("a flag or terminal control in settings is rejected before placement", async () => {
    const place = async () => { throw new Error("must not place"); };
    for (const model of ["--flag extra", "-p", "opus\rcommand", "opus\x1b"]) {
      const env = { SPEC_LAUNCH_MODEL: model, TMUX: "1" };
      expect(await launchCommand("/w", ["execute", "alpha", "1"], { place, env, runner: stubRunner([]) })).toContain("SPEC_LAUNCH_MODEL");
    }
  });

  test("an invalid checkout from placement is never typed into a terminal", async () => {
    const runner = stubRunner([]);
    for (const path of ["", "relative", "/w\nnext"]) {
      const env = { TERM_PROGRAM: "iTerm.app" };
      const place = async () => ({ ok: true as const, value: { ...added, path } });
      expect(await launchCommand("/w", ["execute", "alpha", "1"], { place, env, runner })).toContain("checkout");
    }
    expect(started(runner)).toEqual([]);
  });

  test("a lost reply does not offer to run the same command again", async () => {
    const runner = stubRunner([[["osascript"], { code: 1, stderr: "timed out after 15000 ms" }]]);
    const place = async () => { throw new Error("must not place"); };
    const reply = await launchCommand("/w", ["prep", "alpha"], { place, env: { TERM_PROGRAM: "iTerm.app" }, runner });
    expect(reply).toContain("unknown");
    expect(reply).not.toContain("claude -n");
    expect(runner.calls).toHaveLength(1);
  });
});

describe("launchCommand of a Codex session", () => {
  const THREAD = "019c0000-0000-7000-8000-000000000001";
  const env = { CODEX_THREAD_ID: "019c0000-0000-7000-8000-00000000000a" };
  const uncertain = { kind: "uncertain", reason: "no answer" } as const;

  function codex(outcome: StartOutcome, lookup: StartLookup = { kind: "unknown", reason: "silent" }) {
    const requests: StartRequest[] = [], lookups: string[] = [];
    const host: WorkerHost = {
      ...noCodex,
      async start(request, gate) {
        requests.push(request);
        const { title, cwd } = request;
        if (outcome.kind !== "not-started") await gate({ title, cwd, thread: { id: THREAD, digest: "d" } }, () => {});
        return outcome;
      },
      async find({ thread }) {
        lookups.push(thread!.id);
        return lookup;
      },
    };
    return { host, requests, lookups };
  }
  const started = { kind: "started", worker: { id: "codex-" + THREAD, sessionId: THREAD } } as const;
  const place = async () => ({ ok: true as const, value: { kind: "found" as const, branch: "feat/alpha", path: "/trees/alpha" } });

  test("opens a Codex chat in the phase's tree and never a terminal", async () => {
    const { host, requests } = codex(started), runner = stubRunner([]);
    const report = await launchCommand("/w", ["execute", "alpha", "6"], { place, env: { ...env, TMUX: "1" }, runner, codex: host });
    expect(report.split("\n").at(-1)).toBe(`Launched: Codex — alpha execute 6 · codex://threads/${THREAD}`);
    expect(requests).toMatchObject([{ cwd: "/trees/alpha", title: "alpha execute 6", skill: expect.stringMatching(/skills\/spec\/SKILL\.md$/), prompt: expect.stringContaining("Request: execute alpha 6") }]);
    // Only a crew's brief starts with this.
    expect(requests[0]!.prompt).not.toStartWith("Assigned crew member");
    expect(runner.calls.some(([program]) => program === "tmux")).toBeFalse();
  });

  test("a plain review assigns one panel lead and still requires delegation", async () => {
    const { host, requests } = codex(started);
    const report = await launchCommand("/w", ["review", "alpha"], { place, env, runner: stubRunner([]), codex: host });
    expect(report).toBe(`Launched: Codex — alpha review · codex://threads/${THREAD}`);
    expect(requests).toHaveLength(1);
    const { prompt, skill } = requests[0]!;
    expect(prompt).toStartWith(`Use ${skill} and the native-entry.md beside it. Request: review alpha\n`);
    expect(prompt).toMatch(/lead.*persona council.*delegat.*five specialists/i);
    expect(prompt).toContain("no other top-level review chat");
    expect(prompt).not.toContain("User guidance:");
  });

  test("only a Codex review forwards literal guidance and separate author context", async () => {
    const { host, requests } = codex(started), deps = { place, env, runner: stubRunner([]), codex: host };
    const guidance = "- Check Sam's $HOME\n- Keep --quiet";
    const context = "- The layout's agreed.\n- $HOME is literal.";
    const args = ["review", "alpha", "--prompt=" + guidance, "--context=" + context];
    await launchCommand("/w", args, deps);
    expect(requests[0]!.prompt).toMatch(/persona council.*five specialists.*\nUser guidance:/);
    expect(requests[0]!.prompt).toEndWith(`User guidance:\n${guidance}\nAuthor context:\n${context}`);
    expect(await launchCommand("/w", args, { ...deps, env: {} })).toContain("only reach a reviewer");
    expect(await launchCommand("/w", ["review", "alpha"], { ...deps, env: {} })).toEndWith("'/spec-driven:spec review alpha'");
    expect(await launchCommand("/w", ["execute", "alpha", "6", "--prompt", "x"], deps)).toContain("usage");
    expect(requests).toHaveLength(1);
  });

  test("a lost answer is looked up once, and its place stays when nobody can tell", async () => {
    const places: string[] = [];
    const tabs = { open: async () => ({ ok: true as const, value: {
      placedIn: async () => ({ ok: true as const, value: undefined }), giveUp: async () => { places.push("given up"); return undefined; } } }) };
    const run = (outcome: StartOutcome, lookup?: StartLookup) => {
      const { host, lookups } = codex(outcome, lookup);
      return launchCommand("/w", ["execute", "alpha", "6"], { place, tabs, env, runner: stubRunner([]), codex: host }).then((said) => ({ said, lookups }));
    };
    const found = await run(uncertain, { kind: "found", worker: started.worker });
    expect([found.lookups, found.said]).toEqual([[THREAD], expect.stringContaining("Launched: Codex")]);
    const unknown = await run(uncertain);
    expect(unknown.said).toContain(`codex://threads/${THREAD}`);
    expect(unknown.said).not.toContain("Launched");
    expect(places).toEqual([]);
    expect((await run({ kind: "not-started", reason: "no daemon" })).said).toBe("launch: no daemon");
    expect(places).toEqual(["given up"]);
  });
});

describe("launchCommand of somebody who leads a crew", () => {
  let crew: CrewInHub | undefined;
  afterEach(() => { crew?.cleanup(); crew = undefined; });
  const PLAN = "# Alpha\n\n- [ ] Phase 1 — Accounts → `phases/phase-1.md`\n- [ ] Phase 2 — Answer → `phases/phase-2.md`\n";
  const LED_BACK = "launch: nothing opened. alpha 1 belongs to your crew. Next: crew launch execute alpha 1";
  const OPENED = "run this in a new terminal: cd";

  // As `spec.ts launch` is wired. A plan in files, because launch reads the real one.
  async function crewWithPlan(options?: Parameters<typeof crewInHub>[0], meta = "status: active") {
    const f = crew = await crewInHub(options);
    f.tree.spec("alpha", { "CLAUDE.md": `---\n${meta}\n---\n`, "progress.md": PLAN,
      "phases/phase-1.md": "---\nwork: setup\ncode: false\n---\n- [ ] Create the account\n", "phases/phase-2.md": "---\nwork: ask\ncode: false\n---\n- [ ] Ask Jane\n" });
    let folders = 0;
    const { place } = f.deps;
    f.deps.place = async (...asked) => { folders++; return place!(...asked); };
    const by = (deps: CrewDeps) => (phase = "1") => launchCommand(f.root, ["execute", "alpha", phase], systemLaunchDeps(f.root, { crews: f.crews, deps }));
    return { ...f, asLeader: by(f.deps), asStranger: by(f.session("stranger", "/elsewhere").deps), folders: () => folders };
  }

  test.each([["of this spec", { spec: "alpha" }], ["of the whole board", {}]] as const)("its overseer is led back to a crew %s, and nothing is made", async (_, options) => {
    const f = await crewWithPlan(options);
    expect(await f.asLeader()).toBe(LED_BACK);
    expect([f.folders(), f.workers()]).toEqual([0, []]);
  });

  test("everybody else opens a tab as before", async () => {
    const f = await crewWithPlan();
    expect(await f.asStranger()).toContain(OPENED);
  });

  test("an overseer opens what no crew runs, such as an ask", async () => {
    const f = await crewWithPlan();
    expect(await f.asLeader("2")).toContain(OPENED);
  });

  test("a spec that its crew would refuse, because it is somebody else's, still opens", async () => {
    const f = await crewWithPlan({ spec: "alpha" }, "status: active\nowner: jane");
    expect(await f.asLeader()).toContain(OPENED);
  });

  test("a paused crew says how it goes on, and one that ended is in nobody's way", async () => {
    const f = await crewWithPlan();
    f.change({ state: "paused" });
    expect(await f.asLeader()).toBe("launch: nothing opened. alpha 1 belongs to your crew, and this crew is paused. When the user wants it to go on: crew resume --spec alpha");
    f.change({ state: "finished" });
    expect(await f.asLeader()).toContain(OPENED);
  });

  test("while nobody new may start, its overseer hears why at once and nothing opens", async () => {
    const f = await crewWithPlan();
    f.crews.heldUp = "workers of the older version still run";
    expect(await f.asLeader()).toBe("launch: workers of the older version still run");
    expect(f.folders()).toBe(0);
  });
});
