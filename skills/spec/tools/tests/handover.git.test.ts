import { afterAll, beforeAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { contextPack, systemContextDeps } from "../commands/context";
import { claimCommand } from "../commands/claim";
import { editsCommand } from "../commands/edits";
import { phaseCommand } from "../commands/phase";
import { pushCommand } from "../commands/push";
import { systemOriginReads } from "../context/on-origin";
import { gitAt, gitCommonDir } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { newsOf } from "../sessions/news";
import { inHub, openHub } from "../hub/open";
import { noteTurnEnd } from "../sync/turn-ended";
import { joinedRepo, recordPhase } from "./joined-repo";
import { phaseDeps } from "./command-deps";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";
import { seeOthersWork } from "./others-work";
import { lookHere, sendHere } from "./send-here";
import { createTree } from "./tree";

// December 16: Taras stops in the middle of a phase, with a commit, a tick and open edits, and closes the lid. Anton goes on.

const LONG = 60_000, BRANCH = "feat/alpha", HOUR = 60 * 60_000;
const before = process.env.SPEC_HUB, claude = createTree("handover-claude-");
let repo: TestRepo;
beforeAll(() => { repo = joinedRepo("handover-"); }, LONG);
afterAll(() => {
  process.env.SPEC_HUB = before;
  repo.cleanup();
  claude.cleanup();
});

// A person at a computer of their own: a clone, a hub and a name for what they commit.
function person(name: string, host: string) {
  const home = hubFolder(), copy: WorkingCopy = repo.clone(host), session = `session-${name}`, env = { CLAUDE_CODE_SESSION_ID: session };
  const runner: Runner = { run: (argv, options) => argv[0] === "ps" || argv[0] === "gh" ? { code: 1, stdout: "", stderr: "not here" } : isolatedRunner.run(argv, { ...options, env: { GIT_AUTHOR_NAME: name, GIT_COMMITTER_NAME: name, ...options?.env } }) };
  const asyncRunner: AsyncRunner = { run: async (argv, options) => runner.run(argv, options) };
  const git = (...args: string[]) => {
    const { code, stdout, stderr } = runner.run(["git", ...args], { cwd: copy.dir });
    if (code !== 0) throw Error(stderr);
    return stdout.trim();
  };
  const here = <Given extends unknown[], T>(work: (...given: Given) => T) => (...given: Given): T => {
    process.env.SPEC_HUB = home.root;
    return work(...given);
  };
  // Saved only, as while the lid is closed.
  const deps = phaseDeps({ runner, env, seams: { startSender: () => {} } });
  return {
    ...copy, git, session, home,
    commit(path: string, text: string) {
      copy.write(path, text);
      git("add", path);
      git("commit", "-q", "-m", path);
      return git("rev-parse", "HEAD");
    },
    claim: here(async (now: number, ...args: string[]) => {
      await lookHere(copy.dir, runner);
      return claimCommand(copy.dir, args, { runner, asyncRunner, claudeHome: claude.root, env, now: new Date(now), host, seams: { startSender: () => {} } });
    }),
    tick: here((task: string) => phaseCommand(copy.dir, ["tick", "alpha", "2", task], deps)),
    push: here(() => pushCommand(copy.dir, [], deps)),
    pack: here((now: number, hint: string, observer: string = session) => contextPack(copy.dir, { mode: "execute", name: "alpha", hint }, { ...systemContextDeps(), runner, env: { CLAUDE_CODE_SESSION_ID: observer }, origin: systemOriginReads(runner), now: () => new Date(now), readHeld: () => new Map() })),
    edits: here((action: "restore" | "discard", phase: string = "2") => editsCommand(copy.dir, [action, "alpha", phase], { runner, asyncRunner, env, host })),
    endTurn: here((now: number) => noteTurnEnd(session, { now, host, start: () => {} })),
    look: here(() => seeOthersWork(copy.dir, runner)),
    send: here(() => sendHere({ commonDir: valueOf(gitCommonDir(gitAt(copy.dir, runner))) }, runner)),
    hears: here(async () => {
      const hub = valueOf(openHub()), news = valueOf(await newsOf(hub, session));
      news?.heard();
      hub.close();
      return news?.text ?? "";
    }),
    waiting: here(() => valueOf(inHub((hub) => ({ ok: true, value: hub.db.query("SELECT kind FROM unsent").all().length })))),
  };
}

const onOrigin = (pattern: string) => repo.git("ls-remote", "origin", pattern).split("\n").filter(Boolean).map((line) => line.split("\t")[0]!);

test("Anton goes on where Taras stopped, and nothing that Taras did is lost or lands on Anton's branch", async () => {
  using _ = { [Symbol.dispose]: () => { for (const { home } of [taras, anton]) home[Symbol.dispose](); } };
  const taras = person("Taras", "tmac"), anton = person("Anton", "amac"), start = Date.now();

  taras.git("checkout", "-q", "-b", BRANCH);
  expect(await taras.claim(start, "take", "alpha", "2")).toContain("claim: took alpha phase 2");
  expect(taras.git("config", `branch.${BRANCH}.merge`), "a bare git push goes there, not to main").toBe(`refs/heads/${BRANCH}`);
  const first = taras.commit("src/one.ts", "one\n");
  taras.write("src/two.ts", "half of two\n");
  taras.write(".env", "TOKEN=1\n");
  taras.endTurn(start);
  await taras.send();
  expect(onOrigin(`refs/heads/${BRANCH}`), "nobody pushed").toEqual([first]);
  expect(onOrigin("refs/spec-saved/*")).toHaveLength(1);
  expect(await taras.hears()).toContain("Not in the copy of your edits, and so only on this computer: .env");
  // Then he works on, and the lid closes before anything leaves.
  const late = taras.commit("src/three.ts", "three\n");
  expect(await taras.tick("2.3")).toContain("2.3 done");

  await anton.look();
  expect(await anton.claim(start, "take", "alpha", "2", "--continue")).toContain("Taras@tmac showed life on phase 2");
  const later = start + 3 * HOUR, pack = await anton.pack(later, "continue", taras.session);
  expect(pack).toContain("Picked: Phase 2");
  expect(pack).toContain("Taras still holds phase 2 on tmac");
  expect(pack.match(/Ask once whether to restore/g)).toHaveLength(1);
  expect(pack).toContain('Say "continue" to go on where it stopped.');
  expect(pack).toMatch(/Taras's unsaved work on phase 2 from .+ on tmac, as of .+: 1 edited file\. Not in it: \.env \(looks like a secret by its name\)\./);
  expect(await anton.claim(later, "take", "alpha", "2", "--continue")).toContain(`claim: their work is on ${BRANCH} (on origin)`);
  anton.git("checkout", "-q", BRANCH);
  // He doesn't restore anything.
  const went = anton.commit("src/anton.ts", "went on\n");
  expect(await anton.tick("2.4")).toContain("2.4 done");
  anton.endTurn(later);
  await anton.send();
  expect(await anton.claim(later, "release", "alpha", "2")).toContain("alpha phase 2 goes back by itself");
  await anton.send();
  expect(onOrigin(`refs/heads/${BRANCH}`)).toEqual([went]);

  // Taras opens the lid.
  await taras.look();
  expect(await taras.hears()).toContain("Nobody holds phase 2 of alpha any more. Anton worked on it meanwhile, and it is not finished.");
  await taras.send();
  expect(await taras.hears()).toContain("this session no longer has phase 2 of alpha");
  expect([await taras.tick("2.5"), await taras.push()]).toEqual([expect.stringContaining("no longer has phase 2"), expect.stringContaining("no longer has phase 2")]);
  taras.write("src/two.ts", "all of two\n");
  taras.endTurn(Date.now());
  await taras.send();
  expect(onOrigin(`refs/heads/${BRANCH}`), "Anton's branch").toEqual([went]);
  const [copy = ""] = onOrigin("refs/spec-saved/*");
  expect(recordPhase(repo, "2").tasks.map(({ id, done }) => [id, done])).toEqual([["2.3", false], ["2.4", true], ["2.5", false]]);
  expect([taras.git("rev-parse", "HEAD"), taras.git("status", "--porcelain")]).toEqual([late, "?? .env\n?? src/two.ts"]);

  // Whoever takes it next can have all of it.
  await anton.look();
  expect(await anton.claim(later, "take", "alpha", "2")).toContain("claim: took");
  expect(await anton.edits("restore")).toContain("edits: restored 2 files of Taras");
  expect([anton.git("show", "HEAD:src/anton.ts"), anton.git("status", "--porcelain")]).toEqual(["went on", "?? src/three.ts\n?? src/two.ts"]);
  expect(await Bun.file(`${anton.dir}/src/two.ts`).text()).toBe("all of two\n");
  expect(await anton.pack(later, "2"), "it is not offered again").not.toContain("unsaved work");
  expect(onOrigin("refs/spec-saved/*"), "only Taras's computer deletes it").toEqual([copy]);
}, LONG);

test("a folder that was deleted and made again gets its edits back, and a commit with a key doesn't leave when its phase is taken", async () => {
  const vera = person("Vera", "vmac"), now = Date.now(), copies = () => onOrigin("refs/spec-saved/alpha/3/*");
  using _ = vera.home;
  vera.git("checkout", "-q", "-b", "feat/solo");
  vera.commit("src/deploy.ts", `const key = "${["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join("")}";\n`);
  expect(await vera.claim(now, "take", "alpha", "3")).toBe("claim: took alpha phase 3");
  vera.endTurn(now);
  await vera.send();
  expect(await vera.hears()).toMatch(/has src\/deploy\.ts, which holds what looks like an AWS key/);
  expect(onOrigin("refs/heads/feat/solo")).toEqual([]);
  vera.git("reset", "-q", "--hard", "HEAD^");

  const turn = async (after: number) => {
    vera.endTurn(now + after);
    await vera.send();
  };
  vera.write("src/hours.ts", "three hours of work\n");
  await turn(1_000);
  const [copy] = copies();
  rmSync(vera.dir, { recursive: true });
  repo.git("clone", "-q", repo.origin, vera.dir);
  await vera.claim(now, "take", "alpha", "3");
  await vera.look();
  expect(await vera.pack(now, "3")).toContain("Your unsaved work on phase 3");
  expect(await vera.edits("restore", "3")).toContain("edits: restored 1 file of Vera into");
  expect(await Bun.file(`${vera.dir}/src/hours.ts`).text()).toBe("three hours of work\n");
  expect(await vera.pack(now, "3")).not.toContain("unsaved work on phase 3");

  // Thrown away here, on purpose this time.
  await turn(3_000);
  expect(copies()).toHaveLength(2);
  expect(await vera.hears(), "it was brought back").not.toContain("neither in this folder");
  rmSync(`${vera.dir}/src/hours.ts`);
  await turn(4_000);
  expect(await vera.hears()).toContain("neither in this folder nor in a commit of it: src/hours.ts. Their copy stays on origin.");
  expect(await vera.edits("discard", "3")).toContain("edits: discarded Vera's copy from vmac");
  expect(copies()).toEqual([copy!]);
}, LONG);
