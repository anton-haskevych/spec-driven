#!/bin/zsh
# The accident of 20:44 in a throwaway clone that looks real, with a home of its own.
# Usage: CLAUDE_JOB_DIR=<throwaway> sandbox-exec -f <profile that only lets it write there> zsh accident.zsh <checkout> <real|real-hub|throwaway>
# It expects the checkout from before phase 12aa in $CLAUDE_JOB_DIR/tmp/base, which sets up the board.
set -e
SRC=$1 KIND=$2 X=$CLAUDE_JOB_DIR/tmp/box-$KIND
rm -rf $X; mkdir -p $X/home/.claude/sessions $X/tmp $X/trees; X=$(realpath $X)
export HOME=$X/home TMPDIR=$X/tmp GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@e.x GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@e.x CLAUDE_CODE_SESSION_ID=11111111-1111-4111-8111-111111111111
unset SPEC_HUB CODEX_THREAD_ID
mkdir $X/bin; print '#!/bin/sh\necho "[]"' > $X/bin/gh; print '#!/bin/sh\nexit 1' > $X/bin/claude; cp $X/bin/claude $X/bin/codex; print '#!/bin/sh\necho "$PPID bun test"' > $X/bin/ps; print '#!/bin/sh\nprintf "p$PPID\\ncbun\\nfcwd\\nn/elsewhere\\n"' > $X/bin/lsof; chmod +x $X/bin/*; export PATH=$X/bin:$PATH
git init -q --bare -b main $X/origin.git; git clone -q $X/origin.git $X/app 2>/dev/null; cd $X/app; git checkout -q -b main 2>/dev/null || true
mkdir -p docs/specs/alpha/phases docs/specs/_playbook
print -- '---\ndocs: main\nboard:\n  record: on\n---' > docs/specs/_playbook/settings.md
print -- '---\nstatus: active\n---\n# Alpha' > docs/specs/alpha/CLAUDE.md
print -- '- [x] Phase 1 — Start → `phases/phase-1.md`\n- [ ] Phase 2 — Go → `phases/phase-2.md`' > docs/specs/alpha/progress.md
print -- '---\nneeds: []\npr: A\n---\n- [x] done' > docs/specs/alpha/phases/phase-1.md
print -- '---\nneeds: [1]\npr: B\n---\n- [ ] go' > docs/specs/alpha/phases/phase-2.md
git add -A; git commit -qm start; git push -q origin main; git remote set-head origin main
git worktree add -q -b feat/alpha-pr-a $X/trees/alpha-a main; (cd $X/trees/alpha-a; echo x > x; git add x; git commit -qm x; git push -q origin feat/alpha-pr-a); git merge -q --no-ff -m merge feat/alpha-pr-a; git push -q origin main
mkdir -p .git/spec-driven; print -- "---\nworktrees:\n  root: $X/trees\n---" > .git/spec-driven/local.md
HOME=$X/setup SPEC_HUB=$X/setup-hub bun $CLAUDE_JOB_DIR/tmp/base/skills/spec/tools/spec.ts join alpha 2>&1 | tail -1; sleep 3; git pull -q origin main; rm -rf .git/spec-board/prune
[[ $KIND == *real* ]] && git remote add github https://github.invalid/acme/app.git
[[ $KIND == *hub* ]] && export SPEC_HUB=$X/pointed
bun $SRC/skills/spec/tools/spec.ts context resume alpha > $X/out 2> $X/err || true
sleep 12
print "== $KIND"; head -c 260 $X/out | head -2; echo "err:"; head -3 $X/err
print "folder there: $([[ -d $X/trees/alpha-a ]] && echo yes || echo no) · real hub: $(ls $HOME/.spec-driven 2>/dev/null | tr '\n' ' ') · own: $(find $X/tmp -name 'hub*.sqlite' | sed "s|$X||") · pointed: $(ls $X/pointed 2>/dev/null | tr '\n' ' ') · prune files: $(ls .git/spec-board/prune/_every 2>/dev/null | tr '\n' ' ')"
git checkout -q -b feat/z; echo z > z; git add z; git commit -qm z
print "push: $(bun $SRC/skills/spec/tools/spec.ts push 2>&1 | tail -1)"

print "origin has feat/z: $(git ls-remote origin refs/heads/feat/z | wc -l | tr -d " ")"
cat .git/spec-board/prune/_every/last.txt 2>/dev/null || true
