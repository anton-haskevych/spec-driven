import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planBanner } from "../plan/banner";
import { specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { confirmActiveClaudePlan, prepareActiveClaudePlan } from "../runtime/claude/active-plan";
import type { SessionRef } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import type { nativeTurns } from "./claude-handoff-authority-fixture";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";

type Outcome = Awaited<ReturnType<typeof prepareActiveClaudePlan | typeof confirmActiveClaudePlan>>;
interface Host {
  bin: string;
  own: SessionRef;
  turns: ReturnType<typeof nativeTurns>;
  invoke(step: string, turn?: string): Promise<Outcome>;
  mode: "join" | "lost";
}

export async function activeJoinChecks(repo: TestRepo, { bin, own, turns, invoke, mode }: Host) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const base = remote("rev-parse", "main");
  const progress = "docs/specs/" + SPEC + "/progress.md";
  const original = readFileSync(join(repo.dir, progress), "utf8");
  const refs = () => remote("show-ref");
  const preview = async () => {
    const before = refs();
    turns.user("join " + SPEC);
    const result = await invoke("question");
    if (!result.ok || typeof result.value !== "string") throw Error(result.ok ? "missing preview" : result.reason);
    for (const item of ["origin/main", base, "refs/heads/main", progress, "> On the board since "]) expect(result.value).toContain(item);
    expect(refs()).toBe(before);
    return result.value;
  };
  const before = refs();
  const question = await preview();
  expect(question).toContain("Yes, join this spec");
  expect(question).toContain("Alpha");
  turns.final(question);
  let reply = turns.user("Yes, join this spec");
  const git = Bun.which("git");
  if (!git) throw Error("missing fixture git");
  const pushes = join(bin, "sends");
  const sends = () => existsSync(pushes) ? readFileSync(pushes, "utf8").trim().split("\n") : [];
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh", "for last do :; done", 'if test "$1" = push; then',
    '  echo "$last" >> "' + pushes + '"',
    ...(mode === "lost" ? [
      '  case "$last" in *:' + RECORD_REF + ')',
      '    "' + git + '" "$@" >/dev/null 2>&1 || exit 2',
      '    echo lost >&2', '    exit 1', '  ;; esac',
    ] : []),
    'fi', 'exec "' + git + '" "$@"',
  ].join("\n"), { mode: 0o755 });
  if (mode === "join") {
    expect((await invoke("decline", reply)).ok).toBeFalse();
    expect((await invoke("mutate", reply)).ok).toBeFalse();
    repo.git("switch", "-q", "-c", "other");
    expect((await invoke("approve", reply)).ok).toBeFalse();
    repo.git("switch", "-q", "main");
    expect(refs()).toBe(before);
    const advance = repo.clone("advance");
    advance.write("docs/other.md", "changed");
    advance.commitAll("advance main");
    advance.git("push", "-q", "origin", "main");
    const changed = refs();
    expect((await invoke("approve", reply)).ok).toBeFalse();
    expect(refs()).toBe(changed);
    expect(sends()).toBeEmpty();
    remote("update-ref", "refs/heads/main", base, advance.git("rev-parse", "HEAD"));
    turns.final("Refresh before joining.");
    turns.final(await preview());
    reply = turns.user("Yes, join this spec");
  }
  const first = await invoke("approve", reply);
  if (mode === "join" && !first.ok) throw Error(first.reason);
  const board = remote("rev-parse", RECORD_REF);
  if (mode === "lost") {
    expect(first).toMatchObject({ ok: false, attemptedSha: board, attemptedBy: { ref: own } });
    expect(remote("rev-parse", "main")).toBe(base);
    expect(sends()).toHaveLength(1);
    expect((await invoke("approve", reply)).ok).toBeFalse();
    turns.final("Check the remaining banner.");
    const other = remote("commit-tree", board + "^{tree}", "-p", board, "-m", "other board edit");
    remote("update-ref", RECORD_REF, other, board);
    turns.user("join " + SPEC);
    expect((await invoke("question")).ok).toBeFalse();
    expect(remote("rev-parse", "main")).toBe(base);
    expect(sends()).toHaveLength(1);
    remote("update-ref", RECORD_REF, board, other);
    turns.final("Review the original board.");
    const again = await preview();
    expect(again).toContain("Yes, publish the banner");
    expect(again).toContain(board);
    turns.final(again);
    reply = turns.user("Yes, publish the banner");
    const recovered = await invoke("approve", reply);
    if (!recovered.ok) throw Error(recovered.reason);
    expect(recovered.value).toMatchObject({ kind: "already", sha: board });
  } else expect(first).toMatchObject({ value: { kind: "joined", sha: board } });
  expect(sends()).toHaveLength(2);
  expect(sends()[0]).toBe(board + ":" + RECORD_REF);
  const main = remote("rev-parse", "main");
  expect(sends()[1]).toBe(main + ":refs/heads/main");
  expect(remote("rev-parse", main + "^")).toBe(base);
  const spec = JSON.parse(remote("show", board + ":" + specDocPath(SPEC)));
  expect(spec).toMatchObject({ joinedFrom: base, planVersion: 1 });
  expect(JSON.parse(remote("show", board + ":" + sessionDocPath(own)))).toMatchObject({ ref: own, spec: SPEC });
  const banner = planBanner(original, spec.joinedAt.slice(0, 10));
  if (banner.kind !== "write") throw Error("expected new banner");
  expect(remote("show", main + ":" + progress)).toBe(banner.text.trim());
  expect(remote("diff", "--name-only", base, main)).toBe(progress);
  const after = refs();
  expect((await invoke("approve", reply)).ok).toBeFalse();
  expect(refs()).toBe(after);
  expect(sends()).toHaveLength(2);
  expect(repo.git("rev-parse", "HEAD")).toBe(base);
  expect(repo.git("status", "--porcelain")).toBe("");
}
