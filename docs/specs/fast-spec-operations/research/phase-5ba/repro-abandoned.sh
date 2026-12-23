#!/bin/zsh -f
# Everybody closed their sessions for the update: which crews come in paused, who hears it, and how the lost Codex worker lets go.
# R is the folder of the rehearsal scripts (.git/evidence/fast-spec-operations/move-rehearsal), which build the copy.
# The move is made by a tick of another clone, so CRM hears it from its own next command.
. $R/scripts/lib.zsh; s=abandoned; N=12 W=700; NEW=99999999-aaaa-4aaa-8aaa-999999999999
bun scripts/build.ts $s; bun scripts/host.ts $s up $F of IdeaProjects/$SD busy
P=claude-plugins/spec-driven
before=$(ls s/$s/home/IdeaProjects/crm/.git/spec-board/base | wc -l)
t $s new $P $F crew tick --no-launch --spec fast-spec-operations
bun scripts/host.ts $s up $NEW tab IdeaProjects/crm busy
t $s new crm $NEW crew overseer --spec $X
t $s new crm $NEW crew start --spec $X
t $s new crm $NEW crew give-up execute lead-alerts-worth-answering 12
t $s new crm $NEW crew give-up execute lead-alerts-worth-answering 12
t $s new crm $NEW claim list
t $s new crm $NEW crew resume --spec $X
t $s new crm $NEW crew tick --spec $X
D=daily-payments-by-method   # its phase 6 was stood down before the move
t $s new crm $NEW crew start --spec $D; t $s new crm $NEW crew resume --spec $D; t $s new crm $NEW crew tick --spec $D
sleep 60
t $s new crm $NEW crew overseer --spec $X
print "copies before and after: $before $(ls s/$s/home/IdeaProjects/crm/.git/spec-board/base | wc -l)"
scripts/hub.sh $s; jq -r 'select(.tool=="claude" and .args[0]=="--bg") | .args | index("-n") as $i | "started " + .[$i+1]' s/$s/fake.log
scripts/kill.sh $s; for p in $(cat s/$s/pids); do kill $p 2>/dev/null; done
