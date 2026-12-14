import { realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import type { InteractivePrEvidence } from "../launch/interactive-pr";
import { heldResponse, origin } from "./held-pr-fixture";

export function heldControllerFixture(home: string, project: string, pr: InteractivePrEvidence["pr"], runner: Runner) {
  const bin = join(home, "bin");
  const git = Bun.which("git");
  if (!git || realpathSync(pr.origin) !== join(project, "../origin.git")) throw Error("Expected a local disposable origin");
  writeFileSync(join(bin, "git"), `#!/bin/sh
[ "$GIT_ALLOW_PROTOCOL" = file ] || exit 99
case "$*" in
  "remote get-url --all origin"|"remote get-url --push --all origin") echo '${origin}'; exit 0 ;;
  *"https://"*|*"ssh://"*|"push "*) exit 99 ;;
esac
exec ${Bun.$.escape(git)} "$@"
`, { mode: 0o755 });
  const scoped: Runner = { run: (argv, options) => runner.run(argv, {
    ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file", PATH: bin + ":" + process.env.PATH },
  }) };
  const key = claimOriginKey(gitAt(project, scoped));
  if (!key.ok || !key.value) throw Error("Unknown fixture origin");
  const observation = heldResponse(pr).data.repository.pullRequest;
  const statusCheckRollup = observation.commits.nodes[0]!.commit.statusCheckRollup.contexts.nodes;
  writeFileSync(join(home, "pr-list.json"), JSON.stringify([{ ...pr, statusCheckRollup, reviewDecision: pr.review === "approved" ? "APPROVED" : null }]));
  writeFileSync(join(bin, "gh"), `#!/bin/sh
[ "$GIT_ALLOW_PROTOCOL" = file ] || exit 99
if [ "$1 $2" = "pr list" ]; then cat "$HOME/pr-list.json"; exit; fi
[ "$#" = 12 ] && [ "$1 $2 $3 $4 $5" = "api --hostname github.com graphql -f" ] || exit 98
case "$6" in
  *mutation*) exit 96 ;;
  'query=query HeldPullRequest('*'pullRequest(number: $number)'*) ;;
  *) exit 95 ;;
esac
shift 6
[ "$*" = "-f owner=acme -f name=app -F number=875" ] || exit 97
echo read >> "$HOME/pr-reads"
if [ -e "$HOME/move-head" ] && [ -e ".git/spec-board/workspace.lock" ]; then
  cat "$HOME/pr-moved.json"
else
  cat "$HOME/pr-current.json"
fi
`);
  return {
    originKey: key.value,
    evidence(change: Partial<typeof pr> = {}) {
      writeFileSync(join(home, "pr-current.json"), JSON.stringify(heldResponse({ ...pr, ...change })));
      writeFileSync(join(home, "pr-moved.json"), JSON.stringify(heldResponse({ ...pr, headRefOid: pr.baseRefOid })));
    },
  };
}
