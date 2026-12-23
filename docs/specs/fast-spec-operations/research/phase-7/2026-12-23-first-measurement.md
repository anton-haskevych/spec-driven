# Phase 7: first measurement in a copy of CRM (2026-12-23)

19 linked folders plus main, 13 of them live. The copy's `origin` is on this disk and answers at once, so a round over the network costs about 0.7 s more. `gh` was a stub that waits 1.2 s and gives GitHub's real answers. The machine was busy (load 14 to 20), so these are upper values. Second run of each, nothing changed.

| Command | Time |
|---|---|
| `list` | 2.2 to 2.9 s (9.1 s in the recon, on the code of `6756dcc2` in the real folder, so not the same setup) |
| `board --json` | 2.8 s |
| `plan show` | 3.9 s |
| `ready <spec>` | 0.4 s |
| `crew tick`, `crew launch` | not measured |

The goal of about a second is not reached or shown yet.

One traced `list` of 2.8 s: 1.6 s is five `git status` at once (the folders whose session documents report work, the busy one, and the folders whose turn it was). One of them alone takes 0.15 s when the machine is quiet, up to 0.45 s in the real folders. Eight at once took barely less than one after another, 3.4 s against 3.8 s. The rest, about 1.2 s, is 25 short Git calls of 10 to 20 ms (`git remote get-url origin` seven times), reading and working out main's states (0.5 s) and three `rev-list` (0.2 s).

2.100.0 refused to run in the copy after the branch had used it (`writer protection: repository requires a verified managed writer`, cause not looked into), so there is no side by side number. `crew start` refused all ten specs tried: their old branches exist, hold unverified work, or their PRs match no group. A tick needs a crew, so give it one another way, for example with a small joined spec made in the copy.

## How the copy was made

```bash
#!/bin/bash
# A throwaway copy of CRM: its .git, its folders at the same commits, and a local bare repository as origin.
set -e
C=$HOME/IdeaProjects/crm; X=$1
mkdir -p $X/crm $X/home/.claude/sessions $X/hub $X/bin $X/trees
cp -cR $C/.git $X/crm/.git
rm -rf $X/crm/.git/worktrees $X/crm/.git/hooks $X/crm/.git/index.lock
cp -c $C/.git/index $X/crm/.git/index
git clone -q --bare --local --no-tags $X/crm/.git $X/origin.git
git -C $X/origin.git for-each-ref --format='delete %(refname)' | git -C $X/origin.git update-ref --stdin
git -C $X/crm push -q $X/origin.git '+refs/remotes/origin/*:refs/heads/*' '+refs/spec-board-remote/record:refs/spec-board/record' '+refs/spec-claims-remote/*:refs/spec-claims/*' ':refs/heads/HEAD' 2>&1 | tail -2 || true
git -C $X/origin.git symbolic-ref HEAD refs/heads/main
git -C $X/crm remote set-url origin $X/origin.git
git -C $X/crm config --unset-all core.hooksPath || true
# Without these two lines the copy starts real crews' work and puts its folders beside the real ones.
rm -rf $X/crm/.git/spec-board/crew $X/crm/.git/spec-board/crew-*
printf -- '---\nworktrees:\n  root: "%s"\n---\n' $X/trees > $X/crm/.git/spec-driven/local.md
git -C $X/crm reset -q --hard main
git -C $C worktree list --porcelain | awk '/^worktree /{p=$2} /^HEAD /{h=$2} /^branch /{sub("refs/heads/","",$2); print p, h, $2} /^detached/{print p, h, "-"}' | tail -n +2 > $X/list
while read -r p h b; do
  n=$(basename $p)
  if [ "$b" = - ]; then git -C $X/crm worktree add -q --detach $X/trees/$n $h; else git -C $X/crm worktree add -q $X/trees/$n $b; fi
done < $X/list
echo done
```

**What went wrong.** The first copy kept CRM's crews and its `spec-driven/local.md`. The first `crew` command moved those crews into the copy's hub and started a coordinator, which kept running and tried to start their work. It cut six folders in the real `~/claude-worktrees/crm`. `claude` was a stub, so no session started, and `origin` was local, so nothing was pushed. The folders and the copy were removed. The script above has the two lines that prevent it, but they were not tried yet. That coordinator also ran during the later timings here.

After measuring, stop what still runs (`pgrep -f <copy>` and the coordinator with the copy's `SPEC_HUB`) and look at `git worktree list` in the copy before deleting it.

Then, or the numbers mean nothing:

- Run a plain `git status` once in every folder. Fresh indexes make each later `--no-optional-locks` status hash all 78,000 files again, and the look times out.
- Copy `~/.claude/sessions/*.json` into the copy's home with each `cwd` rewritten. Give the calling session a file of its own, busy and in the main folder, or `crew` refuses.
- Put stubs for `claude`, `codex`, `osascript` and `gh` first on `PATH`. A tick in the copy would otherwise stop real workers.
- Start commands with `env -i`, `HOME` and `SPEC_HUB` in the copy.

`bun --preload trace.ts spec.ts …` lists every process a command starts:

```ts
// Logs every process a command starts, and how long it took.
const t0 = performance.now(), log: string[] = [];
const say = (argv: readonly string[], began: number) => log.push(((began - t0) / 1000).toFixed(2) + " +" + ((performance.now() - began) / 1000).toFixed(2) + " " + argv.join(" ").slice(0, 150));
const sync = Bun.spawnSync, later = Bun.spawn;
Bun.spawnSync = ((argv: string[], ...rest: any[]) => { const b = performance.now(); const r = (sync as any)(argv, ...rest); say(argv, b); return r; }) as any;
Bun.spawn = ((argv: string[], ...rest: any[]) => { const b = performance.now(); const c = (later as any)(argv, ...rest); c.exited.then(() => say(argv, b)); return c; }) as any;
process.on("exit", () => require("fs").writeFileSync("<copy>/trace.txt", log.join("\n") + "\nend " + ((performance.now() - t0) / 1000).toFixed(2) + "\n"));
```
