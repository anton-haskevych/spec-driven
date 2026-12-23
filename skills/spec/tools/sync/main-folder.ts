import { FETCH_COMMITS, hasCommit } from "../core/bring-commit";
import { counted } from "../core/counted";
import { distanceFrom } from "../core/fast-forward";
import { gitAt, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { bookkeeping, change } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { syncMain, type InTheWay, type MainSync } from "../publish/sync-main";
import { withWorkspaceLease } from "../workspaces/coordination";
import { loadWorkspaces, type Workspace } from "../workspaces/list";
import { mainFolderText } from "./rules";

export interface Clone {
  commonDir: string;
  cwd: string;
  runner: Runner;
  network: AsyncRunner;
}

// The folder of this clone that has main open follows main, as far as nobody's work is in the way.
export async function followMain(hub: Hub, project: string, clone: Clone, main: { name: string; tip: string }): Promise<void> {
  const git = gitAt(clone.cwd, clone.runner);
  const trees = loadWorkspaces(git);
  const folder = trees.ok ? trees.value.find(({ branch, prunable }) => branch === main.name && !prunable) : undefined;
  const held = heldBy(hub, clone.commonDir);
  if (!folder || folder.head === main.tip || !await isBehind(git, clone, folder, main.tip)) {
    if (held) bookkeeping.forgetMainFolder(hub, clone.commonDir);
    return;
  }
  if (held?.judged === judgedFor(folder, main.tip) && stillInTheWay(git, folder, held)) return;
  // Commands that change this clone hold a lease of their own, and some expect the folder where they left it. Then the
  // next round does it.
  const moved = await withWorkspaceLease(folder.path, clone.runner, async () => ({
    ok: true as const, value: syncMain(gitAt(folder.path, clone.runner), main.name, { tip: { ok: true, value: main.tip }, source: folder.head }),
  }));
  if (moved.ok) remember(hub, project, clone.commonDir, moved.value, judgedFor(folder, main.tip), held);
}

// Why the main folder of a clone stayed behind, and by how much, when somebody last tried to move it.
export interface HeldBack {
  // The folder's commit and main's.
  judged: string;
  inTheWay: InTheWay;
  behind: number;
}

// `commits`, or one path per line.
const written = (inTheWay: InTheWay) => (inTheWay.kind === "commits" ? "commits" : `edits\n${inTheWay.paths.join("\n")}`);
const judgedFor = ({ head }: Workspace, tip: string) => `${head} ${tip}`;

export function heldBy(hub: Hub, commonDir: string): HeldBack | undefined {
  const found = read(hub, (db) => db.query<{ judged: string; inTheWay: string; behind: number }, [string]>("SELECT judged, in_the_way AS inTheWay, behind FROM main_folders WHERE common_dir = ?").get(commonDir));
  if (!found.ok || !found.value) return undefined;
  const [kind, ...paths] = found.value.inTheWay.split("\n");
  return { ...found.value, inTheWay: kind === "commits" ? { kind } : { kind: "edits", paths } };
}

// The same commits stay in the way. An edit can go away without one.
export function stillInTheWay(git: Git, { path, head }: Workspace, { judged, inTheWay }: HeldBack): boolean {
  if (!judged.startsWith(`${head} `)) return false;
  if (inTheWay.kind === "commits") return true;
  const status = git.run(["-C", path, "--literal-pathspecs", "status", "--porcelain", "-z", "--ignored", "--", ...inTheWay.paths]);
  return status.code === 0 && status.stdout !== "";
}

async function isBehind(git: Git, { cwd, network }: Clone, folder: Workspace, tip: string): Promise<boolean> {
  if (!hasCommit(git, tip)) {
    const fetched = await network.run(["git", ...FETCH_COMMITS, "origin", tip], { ...NETWORK, cwd });
    if (fetched.code !== 0) return false;
  }
  const distance = distanceFrom(git, folder.head, tip);
  return distance.ok && distance.value.behind > 0;
}

function remember(hub: Hub, project: string, commonDir: string, sync: MainSync, judged: string, held: HeldBack | undefined): Result<void> | undefined {
  if (sync.kind === "updated") {
    return change(hub, (db) => {
      db.run("DELETE FROM main_folders WHERE common_dir = ?", [commonDir]);
      return { ok: true, value: undefined, events: [{ project, kind: "main-folder-moved", text: `Your main folder moved forward by ${counted(sync.commits, "commit")}.` }] };
    });
  }
  // Anything else passes by itself.
  if (sync.kind !== "refused" || !sync.inTheWay) return undefined;
  const { behind } = sync;
  const inTheWay = written(sync.inTheWay);
  if (held && written(held.inTheWay) === inTheWay) return bookkeeping.noteMainFolder(hub, commonDir, judged, behind);
  const text = mainFolderText(behind, sync.inTheWay);
  return change(hub, (db) => {
    db.run(`INSERT OR REPLACE INTO main_folders (common_dir, judged, in_the_way, behind) VALUES (?, ?, ?, ?)`, [commonDir, judged, inTheWay, behind]);
    return { ok: true, value: undefined, events: [{ project, kind: "main-folder-held", text }] };
  });
}
