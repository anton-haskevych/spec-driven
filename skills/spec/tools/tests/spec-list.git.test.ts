import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { checkedTable } from "../commands/list";
import { neighborhoodReport } from "../commands/graph";
import { gitAt } from "../core/git";
import { projectOf } from "../hub/project-id";
import { loadSpecsAround } from "../mainline/load-specs";
import { documentsAt } from "../mainline/main-documents";
import { FILES_ONLY } from "../plan/read-plans";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { hubFolder, valueOf } from "./hub-fixture";

let repo: TestRepo, base: string, main: string;
let home: ReturnType<typeof hubFolder>;
const shared = process.env.SPEC_HUB;

const guide = (status: string, more = "") => `---\nstatus: ${status}\n${more}---\n# Spec\n`;
const plan = (...done: boolean[]) => done.map((each, at) => `- [${each ? "x" : " "}] Phase ${at + 1} — P → \`phases/phase-${at + 1}.md\`\n`).join("");
const phase = "---\nwork: code\n---\n## Deliverables\n- [ ] Do it\n";

function spec(copy: WorkingCopy, name: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) copy.write(`docs/specs/${name}/${file}`, text);
}

// Everything that can part a checkout from main, all at once: the cases may not hide each other.
beforeAll(() => {
  repo = repoWithOrigin("spec-list-");
  for (const name of ["edited", "committed", "moved", "moved-later", "removed-here", "removed-on-main", "newer-on-main", "both"])
    spec(repo, name, { "CLAUDE.md": guide("draft"), "progress.md": plan(false), "phases/phase-1.md": phase });
  spec(repo, "prep", { "CLAUDE.md": guide("draft") });
  repo.write("landing/docs/specs/nested/CLAUDE.md", guide("draft"));
  repo.commitAll("specs");
  base = repo.git("rev-parse", "HEAD");
  repo.git("push", "-q", "origin", "HEAD:main");

  const elsewhere = repo.clone("elsewhere");
  spec(elsewhere, "newer-on-main", { "CLAUDE.md": guide("active"), "progress.md": plan(true) });
  spec(elsewhere, "both", { "CLAUDE.md": guide("paused") });
  spec(elsewhere, "new-on-main", { "CLAUDE.md": guide("draft", "needs: [edited]\n") });
  elsewhere.git("rm", "-rq", "docs/specs/removed-on-main");
  elsewhere.commitAll("main goes on");
  elsewhere.git("push", "-q", "origin", "HEAD:main");
  main = elsewhere.git("rev-parse", "HEAD");
  repo.git("fetch", "-q");
  repo.git("remote", "set-head", "origin", "main");

  repo.git("switch", "-qc", "work");
  spec(repo, "committed", { "CLAUDE.md": guide("active") });
  spec(repo, "added-and-committed", { "CLAUDE.md": guide("draft") });
  repo.git("mv", "docs/specs/moved", "docs/specs/moved-to");
  repo.commitAll("not pushed");
  spec(repo, "edited", { "progress.md": plan(true, false), "phases/phase-2.md": phase.replace("code", "design") });
  spec(repo, "both", { "progress.md": plan(true) });
  spec(repo, "added", { "CLAUDE.md": guide("draft"), "progress.md": plan(false), "phases/phase-1.md": phase });
  spec(repo, "prep", { "progress.md": plan(false, false), "phases/phase-1.md": phase, "phases/phase-2.md": phase });
  renameSync(join(repo.dir, "docs/specs/moved-later"), join(repo.dir, "docs/specs/moved-just-now"));
  rmSync(join(repo.dir, "docs/specs/removed-here"), { recursive: true });
});
afterAll(() => repo.cleanup());
beforeEach(() => { home = hubFolder(); process.env.SPEC_HUB = home.root; });
afterEach(() => { process.env.SPEC_HUB = shared; home[Symbol.dispose](); });

// The last round found main at `tip`.
function mainIs(tip: string) {
  const project = projectOf(repo.origin, join(repo.dir, ".git")).id;
  home.open();
  home.raw(db => db.run("INSERT INTO synced (project, main_name, main_tip) VALUES (?, 'main', ?) ON CONFLICT (project) DO UPDATE SET main_tip = excluded.main_tip", [project, tip]));
}
const keep = (tip: string) => valueOf(documentsAt(gitAt(repo.dir, isolatedRunner), tip));

const HUBS: Record<string, () => void> = {
  "a current hub": () => { mainIs(main); keep(main); },
  "a hub that has older documents": () => { mainIs(base); keep(base); mainIs(main); },
  "a hub that hasn't heard of the newest main": () => { mainIs(base); keep(base); },
  "an empty hub": () => { home.open(); },
};

const LISTED = {
  added: "draft 0/1", "added-and-committed": "draft 0/0", both: "paused 1/1", committed: "active 0/1", edited: "draft 1/2",
  "moved-just-now": "draft 0/1", "moved-to": "draft 0/1", nested: "draft 0/0", "new-on-main": "draft 0/0", "newer-on-main": "active 1/1", prep: "draft 0/2",
};

for (const [name, prepare] of Object.entries(HUBS)) test(`with ${name} the list has every spec of main and of this checkout, as it is now`, () => {
  prepare();
  const table = valueOf(checkedTable(repo.dir, ["all", "--json"], "2026-12-29", FILES_ONLY, isolatedRunner));
  const { specs }: { specs: { name: string; status: string; left: string; progress: { done: number; total: number } }[] } = JSON.parse(table);
  expect(Object.fromEntries(specs.map(({ name, status, progress }) => [name, `${status} ${progress.done}/${progress.total}`]))).toEqual(LISTED);
  // Its second phase is a file that Git doesn't know yet.
  expect(specs.find(({ name }) => name === "edited")?.left).toBe("left: design 1");
  // One spec sees the same: main's new spec needs one that is only half done here.
  const { nodes } = loadSpecsAround(repo.dir, ["edited"], FILES_ONLY, isolatedRunner);
  expect([...nodes.keys()].toSorted()).toEqual(["edited", "new-on-main"]);
  expect(neighborhoodReport(nodes, "edited", repo.dir)).toContain("needed by: new-on-main");
});

test("without a main to read, every spec comes from this checkout", () => {
  const alone = repo.clone("alone");
  alone.git("remote", "remove", "origin");
  spec(alone, "mine", { "CLAUDE.md": guide("draft", "needs: [both]\n") });
  const { nodes } = loadSpecsAround(alone.dir, ["both"], FILES_ONLY, isolatedRunner);
  expect(nodes.get("newer-on-main")?.status).toBe("active");
  expect(neighborhoodReport(nodes, "both", alone.dir)).toContain("needed by: mine");
});
