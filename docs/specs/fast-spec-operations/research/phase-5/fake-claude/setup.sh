#!/bin/bash
# A throwaway computer with its own HOME, hub, Git config, origin, claude and gh, to try the real commands once.
#   bash setup.sh <checkout to try> <folder that doesn't exist yet>, then: source <folder>/env.sh
#   overseer <uuid>              a session that may direct a crew
#   as <uuid> crew start ...     a command of that session in the main checkout
#   worker "<title>" <command>   a command of a started worker in its own folder
#   finish "<title>"             its process is gone and its job is done
#   clean                        stops every process, the coordinator too
set -e
REPO=$(cd "$1" && pwd -P); [ ! -e "$2" ] || { echo "$2 exists already"; exit 1; }
mkdir -p "$2"; R=$(cd "$2" && pwd -P); mkdir -p "$R"/home/.claude/{sessions,jobs} "$R"/bin "$R"/hub
cat > $R/gitconfig <<G
[user]
	name = Test Person
	email = test@example.com
[init]
	defaultBranch = main
[protocol "file"]
	allow = always
G
cat > $R/bin/claude <<'C'
#!/usr/bin/env bun
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
const home = process.env.CLAUDE_CONFIG_DIR ?? join(process.env.HOME!, ".claude"), args = process.argv.slice(2);
appendFileSync(join(process.env.HOME!, "claude-calls.log"), JSON.stringify(args.map(a => a.slice(0, 120))) + "\n");
const job = (id: string) => join(home, "jobs", id, "state.json");
const began = (pid: number) => spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { env: { ...process.env, TZ: "UTC", LC_ALL: "C" } }).stdout.toString().trim();
function run(id: string, sessionId: string, name: string, cwd: string) {
  const child = spawn("sleep", ["3600"], { detached: true, stdio: "ignore" }); child.unref();
  const now = new Date().toISOString();
  mkdirSync(join(home, "jobs", id), { recursive: true });
  writeFileSync(job(id), JSON.stringify({ state: "working", inFlight: { tasks: 0, queued: 0, kinds: [], drainableMonitors: 0 }, sessionId, name, cwd, createdAt: now, updatedAt: now }));
  writeFileSync(join(home, "sessions", child.pid + ".json"), JSON.stringify({ pid: child.pid, sessionId, cwd, startedAt: Date.now(), updatedAt: Date.now(), procStart: began(child.pid!), kind: "bg", jobId: id, status: "busy", name, nameSource: "user" }));
  console.log(`backgrounded · ${id} · ${name}`);
}
if (args[0] === "--version") console.log("2.1.357 (Claude Code)");
else if (args[0] === "--bg" && args[1] === "--resume") { const d = JSON.parse(readFileSync(job(args[2]!.slice(0, 8)), "utf8")); run(args[2]!.slice(0, 8), args[2]!, d.name, d.cwd); }
else if (args[0] === "--bg") { const s = crypto.randomUUID(); run(s.slice(0, 8), s, args[args.indexOf("-n") + 1]!, process.cwd()); }
else if (args[0] === "stop" || args[0] === "rm") {
  for (const f of readdirSync(join(home, "sessions"))) { const s = JSON.parse(readFileSync(join(home, "sessions", f), "utf8")); if (s.jobId === args[1]) { try { process.kill(s.pid); } catch {} rmSync(join(home, "sessions", f)); } }
  if (args[0] === "rm") rmSync(join(home, "jobs", args[1]!), { recursive: true, force: true });
} else process.exit(1);
C
cat > $R/bin/gh <<'G'
#!/bin/bash
echo "$@" >> "$HOME/gh-calls.log"
case "$*" in "pr view"*) echo "no pull requests found for branch" >&2; exit 1;; *graphql*) echo '{"data":{"repository":{}}}';; *) echo '[]';; esac
G
chmod +x $R/bin/*
# An overseer: a process and its session file. `end <title>` is a worker whose process is gone.
cat > $R/env.sh <<E
R=$R; REPO=$REPO
BASE=(env -i HOME=$R/home SPEC_HUB=$R/hub GIT_CONFIG_GLOBAL=$R/gitconfig GIT_CONFIG_NOSYSTEM=1 PATH=$R/bin:$(dirname $(which bun)):/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin TMPDIR=$TMPDIR LANG=en_US.UTF-8 USER=\$USER)
E
cat >> $R/env.sh <<'E'
overseer() { sleep 3600 >/dev/null 2>&1 & local p=$!; disown; printf '{"pid":%s,"sessionId":"%s","cwd":"%s","startedAt":%s000,"updatedAt":%s000,"procStart":"%s","kind":"interactive","status":"busy"}' $p $1 $R/main $(date +%s) $(date +%s) "$(TZ=UTC LC_ALL=C ps -o lstart= -p $p | xargs)" > $R/home/.claude/sessions/$p.json; }
as() { local s=$1; shift; (cd $R/main && "${BASE[@]}" CLAUDE_CODE_SESSION_ID=$s bun $REPO/skills/spec/tools/spec.ts "$@"); }
finish() { python3 - "$R/home/.claude" "$1" <<'P'
import json,glob,os,sys,signal
h,t=sys.argv[1:]
for f in glob.glob(h+'/sessions/*.json'):
    s=json.load(open(f))
    if s.get('name')==t:
        os.kill(s['pid'],signal.SIGTERM); os.remove(f)
        j=f"{h}/jobs/{s['jobId']}/state.json"; d=json.load(open(j)); d['state']='done'; json.dump(d,open(j,'w')); print('ended',t,s['jobId'])
P
}
clean() { for f in $R/home/.claude/sessions/*.json; do kill $(basename $f .json) 2>/dev/null; done; pkill -f "$REPO/skills/spec/tools/commands/crew/coordinator-main.ts" 2>/dev/null; true; }
sid() { python3 -c "
import json,glob,sys
for f in glob.glob('$R/home/.claude/sessions/*.json'):
    s=json.load(open(f))
    if s.get('name')=='$1': print(s['sessionId'], s['cwd'])"; }
worker() { local t=$1; shift; read -r s c <<< "$(sid "$t")"; (cd $c && "${BASE[@]}" CLAUDE_CODE_SESSION_ID=$s bun $REPO/skills/spec/tools/spec.ts "$@"); }
E
export GIT_CONFIG_GLOBAL=$R/gitconfig
git init -q --bare $R/origin.git; git clone -q $R/origin.git $R/main 2>/dev/null; cd $R/main
mkdir -p docs/specs/_playbook docs/specs/alpha/{phases,ledger} src
printf -- '---\ndocs: main\nboard:\n  record: on\n---\n' > docs/specs/_playbook/settings.md
printf -- '---\nstatus: active\ncreated: 2026-12-20T10:00:00-08:00\nupdated: 2026-12-20T10:00:00-08:00\n---\n# Alpha\n' > docs/specs/alpha/CLAUDE.md
printf '# Progress\n\n## Phases\n- [ ] Phase 1 — One → `phases/phase-1-one.md`\n- [ ] Phase 2 — Two → `phases/phase-2-two.md`\n- [ ] Phase 3 — Three → `phases/phase-3-three.md`\n' > docs/specs/alpha/progress.md
mkdir -p docs/specs/alpha/reviews; echo '# Review' > docs/specs/alpha/reviews/2026-12-21-plan.md
printf '# Ledger Index (layout v1)\n' > docs/specs/alpha/ledger/INDEX.md
printf '# Code map\n' > docs/specs/alpha/code-map.md; printf '# Design\n' > docs/specs/alpha/design.md
for i in 1:one:A:'[]' 2:two:B:'[]' 3:three:A:'[1]'; do IFS=: read n s g d <<< "$i"; printf -- '---\nneeds: %s\npr: %s\n---\n# Phase %s — %s\n\n**Goal:** %s\n\n## Deliverables\n- [ ] Write %s\n- [ ] Test %s\n' "$d" $g $n $s $s $s $s > docs/specs/alpha/phases/phase-$n-$s.md; done
git add -A; git commit -qm start; git push -q origin main; git remote set-head origin main
echo ready $R
