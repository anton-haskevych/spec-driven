import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RECORD_LAYOUT } from "../record/layout";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { projectCrews } from "../crew/project-crews";
import { isSession } from "../crew/rules/crews";
import { openHub } from "../hub/open";
import { valueOf } from "./hub-fixture";
import { selectedAppleGit } from "./installed-commands";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { phaseDoc, task } from "./record-factories";

// The installed `finish`, whose process is killed with every push it makes, before the push or after it.

const SESSION = "ab12cd34-0000-4000-8000-000000000000";
const NOTE = { by: SESSION, at: "2026-12-23T10:00:00Z", note: "Go on with four" };
const git = selectedAppleGit() ?? Bun.which("git")!;
let repo: TestRepo, tree: WorkingCopy, own: WorkingCopy, bin: string;

beforeAll(() => {
  repo = joinedRepo("spec-finish-", [phaseDoc({ id: "2", file: "phases/phase-2.md", handoff: NOTE, tasks: [task({ id: "2.3", text: "three", done: true, evidence: "x" }), task({ id: "2.4", text: "four" })] }),
    phaseDoc({ id: "9", file: "phases/phase-9.md", work: "check", code: false, needs: ["2"], tasks: [task({ id: "9.1", text: "look" })] })], { status: "draft", layout: RECORD_LAYOUT });
  tree = repo.addWorktree("alpha", "feat/alpha");
  own = repo.addWorktree("alpha-work-9", "work/alpha/9");
  bin = join(repo.root, "bin");
  mkdirSync(join(repo.root, "home"), { recursive: true });
  mkdirSync(bin);
  const shim = (name: string, script: string) => writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  // Only pushes of the command itself. What it saves on the board is sent by a process of its own.
  shim("git", `for word; do [ "$word" = push ] && ps -o command= -p $PPID | grep -q "spec.ts finish" && mv "${repo.root}/kill" "${repo.root}/kill.$$" 2>/dev/null && how=$(cat "${repo.root}/kill.$$"); done
[ "$how" = before ] && kill -9 $PPID && exit 1
[ -z "$how" ] && exec ${git} "$@"
${git} "$@"; kill -9 $PPID`);
  shim("gh", `[ "$2" = list ] && echo "[]" && exit 0; echo 'no pull requests found for branch "feat/alpha"' >&2; exit 1`);
});
// The cleanup it starts in the background may still write.
afterAll(() => rmSync(repo.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

const typeAs = (session: string, ...command: string[]) => typeIn(tree, session, ...command);
const typeIn = (folder: WorkingCopy, session: string, ...command: string[]) => {
  const { stdout, stderr, signalCode } = Bun.spawnSync([process.execPath, join(import.meta.dir, "../spec.ts"), ...command], { cwd: folder.dir, env: {
    PATH: `${bin}:${process.env.PATH}`, HOME: join(repo.root, "home"), SPEC_HUB: join(repo.root, "hub"), CLAUDE_CODE_SESSION_ID: session, TMPDIR: process.env.TMPDIR,
    GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com", GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  return { said: stdout.toString() + stderr.toString(), isKilled: signalCode !== undefined };
};
const type = (...command: string[]) => typeAs(SESSION, ...command);
const onOrigin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
// A process in the background gives the phase back and takes the session off the board.
async function givenBack() {
  for (const until = Date.now() + 40_000; onOrigin("for-each-ref", "refs/spec-claims") || onOrigin("ls-tree", "-r", "--name-only", "refs/spec-board/record").includes("sessions/"); await Bun.sleep(100))
    if (Date.now() > until) throw Error("nobody gave the phase back");
}

test("a finish that is killed with each of its pushes ends with everything sent and the phase free", async () => {
  expect(type("claim", "take", "alpha", "2").said).toContain("claim: took alpha phase 2");
  tree.write("src/a.ts", "export {};\n");
  tree.write("docs/specs/alpha/design.md", "# Design\n");
  tree.commitAll("work");
  let last = { said: "", isKilled: true }, deaths = 0;
  while (last.isKilled && deaths < 20) {
    writeFileSync(join(repo.root, "kill"), deaths === 0 ? "before" : "after");
    last = type("finish", "alpha");
    if (last.isKilled) deaths++;
  }
  expect(deaths).toBeGreaterThan(3);
  expect(last.said).toContain("Yes, you can close. Phase 2 is handed off with 1 of 2 tasks done, and this session's work is on the remote on feat/alpha, whose PR opens when phase 2 is done.");
  await givenBack();
  expect(onOrigin("show", "main:docs/specs/alpha/design.md")).toBe("# Design");
  expect(onOrigin("show", "feat/alpha:src/a.ts")).toBe("export {};");
  expect((JSON.parse(onOrigin("show", "refs/spec-board/record:specs/alpha/spec.json")) as SpecDoc).status).toBe("active");
  expect(existsSync(tree.dir)).toBe(true);
}, 120_000);

test("a commit with a key keeps the session, and nothing of it leaves", () => {
  const next = "ef56ab12-0000-4000-8000-000000000000", before = onOrigin("rev-parse", "feat/alpha");
  expect(typeAs(next, "claim", "take", "alpha", "2").said).toContain("claim: took alpha phase 2");
  tree.write("deploy.txt", ["AK", "IA", "Q3EGRZ7LMNOPWXYZ"].join(""));
  tree.commitAll("deploy");
  const { said } = typeAs(next, "finish", "alpha");
  expect(said.trimEnd()).toEndWith("has deploy.txt, which holds what looks like an AWS key.");
  expect(said).toContain("Not yet:");
  expect(typeAs(next, "publish-docs", "alpha").said).toContain("deploy.txt");
  expect(onOrigin("rev-parse", "feat/alpha")).toBe(before);
  tree.git("reset", "-q", "--hard", "HEAD^");
  expect(typeAs(next, "claim", "release", "alpha").said).toContain("claim: released");
}, 60_000);

test("the next one's work in the folder is nobody else's to judge, and a crew's worker gets no sentence", () => {
  const next = "cd34ab12-0000-4000-8000-000000000000";
  expect(typeAs(next, "claim", "take", "alpha", "2").said).toContain("claim: took alpha phase 2");
  tree.write("src/b.ts", "half\n");
  expect(type("finish", "alpha").said).toContain("Yes, you can close. Phase 2 is handed off with 1 of 2 tasks done, and somebody else works in this folder now.");
  expect(onOrigin("for-each-ref", "refs/spec-claims")).toContain("alpha/2");
  // As its overseer would have started it.
  const hub = valueOf(openHub(join(repo.root, "hub")));
  const { store, project, commonDir } = valueOf(projectCrews(hub, realpathSync(tree.dir), isolatedRunner, Date.now));
  valueOf(store.change((all) => ({ ok: true, value: { ...all,
    runs: [{ id: "r", project, commonDir, spec: "alpha", overseer: "o", runner: "spec-tests", state: "running", workers: 1, babysitters: 1, startedAt: 1 }],
    workers: all.workers.map((worker) => isSession(worker, next) ? { ...worker, run: "r" } : worker) } })));
  hub.close();
  const { said } = typeAs(next, "finish", "alpha");
  expect(said).toContain("Open: there is uncommitted code on feat/alpha (src/b.ts) — commit it");
  expect(said.trimEnd()).toEndWith("Close: not yet");
}, 60_000);

test("a finished check brings its documents to main and its branch to origin, and its script stays on that branch", async () => {
  const session = "9a12cd34-0000-4000-8000-000000000000";
  rmSync(join(repo.root, "kill"), { force: true });
  const say = (...command: string[]) => typeIn(own, session, ...command).said;
  expect(say("claim", "take", "alpha", "9")).toContain("claim: took alpha phase 9");
  own.write("docs/specs/alpha/research/seen.md", "March is there\n");
  own.write("scripts/look.ts", "look();\n");
  own.commitAll("what it saw");
  expect(say("phase", "tick", "alpha", "9", "9.1", "--evidence", "2026-12-29 staging shows March")).toContain("9.1");
  const said = say("finish", "alpha");
  expect(said).not.toContain("Open:");
  expect(said).toContain("Close: safe");
  expect(said).toContain("Phase 9 is done, and this session's work is ");
  expect(onOrigin("show", "main:docs/specs/alpha/research/seen.md")).toBe("March is there");
  expect(onOrigin("ls-tree", "-r", "--name-only", "main")).not.toContain("scripts/look.ts");
  expect(onOrigin("show", "work/alpha/9:scripts/look.ts")).toBe("look();");
}, 60_000);
