import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { boardObserver } from "../commands/crew/observe-board";
import type { AsyncRunner, Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { blobVersion, serializeDoc } from "../record/document";
import { gitAt } from "../core/git";
import { storeStep } from "../record/confirmed";
import type { LookDoes } from "../sync/look-soon";
import { readWaitingFolders } from "../workspaces/shared-look";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeHistory } from "./fake-history";
import { putClaim } from "./claims-in-hub";
import { hubFolder, valueOf } from "./hub-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { gitStub } from "./stub-runner";
import { createTree } from "./tree";

const PROJECT = "example.test/o/r";
const main = (n: number) => `${n}`.padStart(40, "a");
const SPEC_FILES = { "code-map.md": "| File | Why |\n|---|---|\n| `src/shared.ts` | both |\n", "CLAUDE.md": "---\nstatus: active\n---\n# Spec\n" };

// A clone with this many worktrees, each with a commit of its own, and 18 workers here and in the cloud. The board loader,
// its rules and the hub are the real ones. Git is made up, and every question to it is counted.
export function manyFolders(count: number, specs: readonly string[] = ["alpha", "beta", "gamma"]) {
  const home = hubFolder(), tree = createTree("many-folders-"), root = realpathSync(tree.root);
  const before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  mkdirSync(join(root, "claude", "sessions"), { recursive: true });
  const hub = home.open();
  let now = 1_800_000_000_000, tip = 0;
  const history = fakeHistory(new Map([[main(0), []]]));
  const folders = new Map<string, { head: string; edits: string; commits: string }>(Array.from({ length: count }, (_, n) => {
    const head = `${n}`.padStart(40, "b");
    history.parents.set(head, [main(0)]);
    return [`/w/${n}`, { head, edits: "", commits: "" }] as const;
  }));
  const asked: string[] = [], slow = new Set<string>();
  // A status that waits until somebody lets it go.
  const held = new Map<string, Promise<void>>();

  const stub = gitStub({ commonDir: join(root, ".git"), toplevel: root, answers: [
    [["git", "rev-parse", "--show-prefix"], { stdout: "" }],
    [["git", "symbolic-ref", "-q", "--no-recurse", "refs/spec-board-remote/record"], { code: 1 }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", "refs/spec-board-remote/record"], { stdout: "" }],
  ] });
  const answer = (argv: readonly string[], cwd: string | undefined) => {
    const words = argv.join(" "), ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
    if (words.includes("worktree list")) return ok([[root, main(0)], ...[...folders].map(([path, { head }]) => [path, head])].map(([path, head]) => `worktree ${path}\nHEAD ${head}\nbranch refs/heads/${path}\n\n`).join(""));
    if (words.includes("rev-parse --verify --quiet refs/remotes/origin/main")) return ok(main(tip));
    if (words.startsWith("git log -1 --format=%cI")) return ok(new Date(now).toISOString());
    if (words.startsWith("git log --format=%cI") || words.startsWith("git cat-file -e")) return ok("");
    const folder = folders.get(cwd ?? "");
    if (words.includes(" status ")) return ok(folder?.edits ?? "");
    if (words.includes(" diff ")) return ok(folder?.commits ?? "");
    return history.answer(argv);
  };
  const runner: Runner = { run(argv, options) {
    asked.push(`${options?.cwd ?? ""} ${argv.join(" ")}`);
    return answer(argv, options?.cwd) ?? stub.run(argv, options);
  } };
  const asyncRunner: AsyncRunner = { async run(argv, options) {
    const { cwd = "" } = options ?? {}, isStatus = argv.includes("status");
    asked.push(`${cwd} ${argv.join(" ")}`);
    if (isStatus) await held.get(cwd);
    if (isStatus && slow.has(cwd)) return { code: 124, stdout: "", stderr: "timed out after 10000 ms" };
    return answer(argv, cwd) ?? stub.run(argv, options);
  } };
  const looks: { dir: string; does?: LookDoes }[] = [];
  const deps = crewDepsOn(runner, { asyncRunner, startLook: (dir, does) => void looks.push({ dir, ...(does && { does }) }), claudeHome: join(root, "claude"), now: () => new Date(now), env: { CLAUDE_CODE_SESSION_ID: "overseer" },
    upkeep: () => ({ ok: true, value: { hub, project: PROJECT, news: () => 0, close() {}, freshness: () => ({ ok: false, reason: "not asked" }), settle: async () => {}, current: async () => {}, refresh: async () => { saw(hub, main(tip), now); return true; } } }) });
  seed(hub, root, count, now, specs);

  return {
    root, hub, deps, folders, slow, held, asked,
    // The looks that were started behind a command.
    looks,
    // As the process does it that a command starts for folders.
    async lookBehind() { for (const _ of looks.splice(0)) await readWaitingFolders(gitAt(root, runner), asyncRunner, () => now); },
    now: () => now,
    later(seconds: number) { now += seconds * 1000; },
    mainMoves() { tip++; history.parents.set(main(tip), [main(tip - 1)]); },
    commit(path: string) {
      const folder = folders.get(path)!, before = folder.head;
      folder.head = `new ${path} ${before}`.replaceAll(" ", "-");
      history.parents.set(folder.head, [before]);
    },
    // What Git was asked while this ran.
    async during(work: () => Promise<unknown>) {
      const from = asked.length;
      await work();
      const news = asked.slice(from), statuses = news.filter((line) => line.includes(" status ")).map((line) => line.split(" ")[0]!);
      const past = news.filter((line) => /merge-base|rev-list| diff /.test(line)).length;
      return { statuses, history: past, other: news.length - statuses.length - past };
    },
    crew: () => boardObserver(root, deps),
    [Symbol.dispose]() {
      if (before === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = before;
      home[Symbol.dispose]();
      tree.cleanup();
    },
  };
}

function saw(hub: Hub, tip: string, at: number) {
  hub.db.run("PRAGMA query_only = OFF");
  hub.db.run(`INSERT INTO synced (project, record_at, claims_at, main_at, tried_at, prs_at, prs_tried_at, main_name, main_tip) VALUES (?1, ?2, ?2, ?2, ?2, ?2, ?2, 'main', ?3)
    ON CONFLICT (project) DO UPDATE SET record_at = ?2, claims_at = ?2, main_at = ?2, tried_at = ?2, main_tip = ?3, docs_tip = ?3`, [PROJECT, at, tip]);
  hub.db.run("PRAGMA query_only = ON");
}

function seed(hub: Hub, root: string, count: number, at: number, specs: readonly string[]) {
  valueOf(bookkeeping.rememberClone(hub, { commonDir: join(root, ".git"), mainDir: root, origin: "https://example.test/o/r.git" }));
  saw(hub, main(0), at);
  const files = new Map(specs.flatMap((spec) => Object.entries(SPEC_FILES).filter(([file]) => spec !== "gamma" || file !== "code-map.md").map(([file, text]) => [`docs/specs/${spec}/${file}`, text] as const)));
  valueOf(bookkeeping.keepMainDocuments(hub, PROJECT, { was: null, tip: main(0), layout: 2, files }));
  const docs = Object.entries(Object.assign({}, ...specs.map((spec) => joinedDocs(spec, [1, 2, 3, 4, 5, 6].map((id) => phaseDoc({ id: `${id}` }))))) as Record<string, unknown>);
  valueOf(storeStep(hub, PROJECT, { from: undefined, tip: "record-1", events: [], landed: [], documents: { all: true, changes: docs.map(([path, doc]) => ({ path, text: serializeDoc(doc), version: blobVersion(serializeDoc(doc)) })) } }));
  // Half of them in the cloud, which is no folder here.
  for (let n = 0; n < 18; n++) putClaim(hub, PROJECT, { spec: specs[n % specs.length]!, phase: `${Math.floor(n / specs.length) + 1}`, sessionId: `worker-${n}`, workspace: `/w/${n % count}`, claimedAt: new Date(at).toISOString() }, n % 2 ? { host: "cloud", sha: `${n}`.padStart(40, "c") } : { sha: `${n}`.padStart(40, "c") });
}
