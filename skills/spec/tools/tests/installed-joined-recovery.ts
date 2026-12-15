import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import type { SessionRef } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import { cachedFixtureGit } from "./installed-commands";
import { claimPath } from "./claims-managed-fixture";

interface Recovery {
  cwd: string;
  branch: string;
  remote(...args: string[]): string;
  sends(): string[];
}

const lostRejection = "joined-rejection-unacknowledged";

export function dropJoinedRejection(origin: string) {
  const marker = join(origin, lostRejection);
  writeFileSync(marker, "pending\n", { flag: "wx" });
  return () => expect(readFileSync(marker, "utf8")).toBe("lost\n");
}

export function joinedRejectionLost(origin: string) {
  const file = join(origin, lostRejection);
  return existsSync(file) && readFileSync(file, "utf8") === "lost\n";
}

export function traceJoinedPushes(bin: string, pushes: string, cwd: string, origin: string, feature?: string) {
  const git = cachedFixtureGit();
  if (!git) throw Error("missing fixture git");
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh",
    'if test "$1" = "push"; then echo "$*" >> "' + pushes + '"; fi',
    ...(existsSync(join(origin, lostRejection)) ? [
      'if test "$1 $2 $3" = "push --porcelain --atomic" && test -f "' + join(origin, "reject-feature") + '"; then',
      '  "' + git + '" "$@" >/dev/null 2>&1',
      '  test "$?" = 1 || exit 3',
      '  echo lost > "' + join(origin, lostRejection) + '"',
      "  exit 1", "fi",
    ] : []),
    ...(feature ? [
      'if test "$1 $2 $3" = "push --porcelain --atomic"; then',
      '  if test -n "$CODEX_THREAD_ID"; then actor=codex; else actor=claude; fi',
      '  prefix="' + feature + '-$actor"',
      '  test ! -e "$prefix.refs" || exit 2',
      '  "' + git + '" "$@" || exit 3',
      '  "' + git + '" --git-dir="' + origin + '" show-ref > "$prefix.refs" || exit 4',
      '  cat "' + join(cwd, claimPath) + '" > "$prefix.mirror" || exit 5',
      "  exit 0", "fi",
    ] : []),
    'exec "' + git + '" "$@"',
  ].join("\n"), { mode: 0o755 });
}

export function pendingNote({ cwd, branch, remote, sends }: Recovery, actor: SessionRef, note: string) {
  const path = phaseDocPath("alpha", "1");
  const mirror = join(cwd, claimPath);
  const claimed = readFileSync(mirror, "utf8");
  const claim = claimRef("alpha", "1");
  const before = remote("show-ref");
  const board = () => remote("rev-parse", RECORD_REF);
  const base = board();
  const lease = remote("rev-parse", claim);
  const main = remote("rev-parse", "main");
  const head = remote("rev-parse", branch);
  const queue = () => listOutbox(outboxDir(join(cwd, ".git")), [actor.source]);
  const session = sessionDocPath(actor);
  const count = sends().length;
  expect(queue()).toBeEmpty();
  expect(JSON.parse(claimed)).toMatchObject({ ref: actor, originClaimSha: lease });
  const pending = (rejectedHead?: string) => {
    const tip = board();
    expect(remote("show-ref")).toBe(before.replace(base, tip));
    expect(remote("rev-parse", tip + "^")).toBe(base);
    expect(JSON.parse(remote("show", tip + ":" + path)).handoff).toMatchObject({ note, actor: { ref: actor } });
    expect(JSON.parse(remote("show", tip + ":" + session)).ref).toEqual(actor);
    expect(remote("rev-parse", claim)).toBe(lease);
    expect(readFileSync(mirror, "utf8")).toBe(claimed);
    expect(remote("rev-parse", branch)).toBe(head);
    if (rejectedHead) {
      expect(queue()).toBeEmpty();
      expect(sends()[count + 1]).toContain(rejectedHead + ":refs/heads/" + branch);
    } else expect(queue()).toMatchObject([{ command: "paired-progress", attempt: { commit: tip }, actor: { ref: actor } }]);
    expect(sends().slice(count)).toHaveLength(rejectedHead ? 2 : 1);
    expect(sends()[count]).toContain(tip + ":" + RECORD_REF);
    return tip;
  };
  return {
    pending,
    accepted(feature: string, published: string) {
      const files = feature + "-" + actor.source.runtime;
      const landed = remote("rev-parse", board() + "^");
      const ref = " refs/heads/" + branch;
      const snapshot = before.replace(base, landed).replace(head + ref, published + ref);
      expect(readFileSync(files + ".refs", "utf8").trimEnd()).toBe(snapshot);
      expect(readFileSync(files + ".mirror", "utf8")).toBe(claimed);
      expect(remote("rev-parse", landed + "^")).toBe(base);
      expect(JSON.parse(remote("show", landed + ":" + path)).handoff).toMatchObject({ note, actor: { ref: actor } });
      expect(JSON.parse(remote("show", landed + ":" + session)).ref).toEqual(actor);
      expect(remote("rev-parse", branch)).toBe(published);
      expect(sends()[count]).toContain(landed + ":" + RECORD_REF);
      return landed;
    },
    completed(landed: string, retried = false) {
      const final = board();
      expect(remote("rev-parse", final + "^")).toBe(landed);
      expect(remote("diff", "--name-status", landed, final)).toBe("D\t" + session);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(remote("for-each-ref", claim)).toBe("");
      expect(existsSync(mirror)).toBeFalse();
      expect(queue()).toBeEmpty();
      const calls = sends().slice(count + (retried ? 1 : 0));
      expect(calls).toHaveLength(4);
      expect(calls[1]).toContain("--atomic");
      expect(calls[1]).toContain("--force-with-lease=refs/heads/" + branch + ":" + head);
      expect(calls[2]).toContain("--force-with-lease=" + claim + ":" + lease);
      expect(calls[3]).toContain("--force-with-lease=" + RECORD_REF + ":" + landed);
    },
  };
}
