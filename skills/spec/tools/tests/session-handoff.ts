import { expect } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "../core/run";
import type { RuntimeId } from "../runtime/sessions";
import type { TestRepo } from "./git-repo";
import { installedPath } from "./installed-commands";
import type { SessionLeg } from "./session-handoff-child";
import { joinedFixture } from "./shared-handoff";

export function prepareRoundTrip(repo: TestRepo, runner: Runner, first: RuntimeId) {
  const { target } = joinedFixture(repo, runner);
  const second = first === "codex" ? "claude" : "codex";
  const route: RuntimeId[] = [first, second, first];
  const legs = route.map((runtime, index): SessionLeg => {
    const sessionId = runtime + "-" + crypto.randomUUID();
    const home = join(realpathSync(repo.root), "home-" + index);
    mkdirSync(home);
    const tree = repo.clone("receiver-" + index);
    tree.git("checkout", "-q", "-b", target.branch, "origin/" + target.branch);
    return { runtime, cwd: realpathSync(tree.dir), home, reviewer: repo.dir, origin: repo.origin, sessionId, interrupt: index === 1 };
  });
  return async () => {
    const pids = new Set<number>();
    const checkouts = new Set<string>();
    let previous: { actor: unknown; note: string } | undefined;
    for (const [index, leg] of legs.entries()) {
      const child = Bun.spawn([process.execPath, join(import.meta.dir, "session-handoff-child.ts"), JSON.stringify(leg)], {
        cwd: leg.cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 180_000,
        env: {
          HOME: leg.home, TMPDIR: leg.home, PATH: installedPath(leg.home), GIT_ALLOW_PROTOCOL: "file",
          [leg.runtime === "codex" ? "CODEX_THREAD_ID" : "CLAUDE_CODE_SESSION_ID"]: leg.sessionId,
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "spec-tests",
          GIT_AUTHOR_EMAIL: "spec-tests@example.com", GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
        },
      });
      const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, leg.runtime + " leg " + index + "\n" + errors + out).toBe(0);
      const value = JSON.parse(out);
      expect(value.cwd).toBe(leg.cwd);
      expect(value.pid).toBe(child.pid);
      expect(value.actor.ref).toMatchObject({ source: { runtime: leg.runtime }, id: leg.sessionId });
      expect(value.version).toBe(index === 2 ? 2 : 1);
      if (previous) expect(value.incoming).toMatchObject(previous);
      previous = { actor: value.actor, note: value.note };
      pids.add(value.pid);
      checkouts.add(value.cwd);
    }
    expect(pids.size).toBe(3);
    expect(checkouts.size).toBe(3);
    for (const branch of ["main", target.branch]) {
      expect(repo.git("--git-dir", repo.origin, "rev-parse", branch)).toBe(target.head);
    }
  };
}
