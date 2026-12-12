import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { completedHandoffChecks } from "./completed-handoff";
import type { TestRepo } from "./git-repo";
import { handoffHost } from "./native-handoff";

const note = "Continue the joined handoff in the next session.\n";

export async function nativeJoinedChecks(repo: TestRepo, host: Parameters<typeof handoffHost>[0], interrupted: boolean) {
  const { cwd, bin, home, sessionId } = host;
  const { invoke, turns, prompt, message, question, answer, approve } = handoffHost(host);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const ref = claimRef("alpha", "1");
  const claim = remote("rev-parse", ref);
  const path = phaseDocPath("alpha", "1");
  const session = sessionDocPath({ source: LOCAL_CODEX, id: sessionId });
  const board = () => remote("rev-parse", RECORD_REF);
  const phase = () => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const base = board();
  const prior = phase();
  const original = remote("rev-parse", "feat/alpha");
  const main = remote("rev-parse", "main");
  const queue = () => listOutbox(outboxDir(join(cwd, ".git")));
  const mirror = join(cwd, claimPath);
  const bytes = readFileSync(mirror, "utf8");
  const retained = () => {
    expect(remote("rev-parse", ref)).toBe(claim);
    expect(remote("rev-parse", "feat/alpha")).toBe(original);
    expect(remote("show", RECORD_REF + ":" + session)).toContain(sessionId);
    expect(readFileSync(mirror, "utf8")).toBe(bytes);
  };
  if (interrupted) {
    repo.write("src/alpha.ts", "approved work");
    repo.commitAll("work after pickup");
  }
  const head = repo.git("rev-parse", "HEAD");
  const git = Bun.which("git");
  if (!git) throw Error("missing fixture git");
  const moved = remote("commit-tree", base + "^{tree}", "-p", base, "-m", "competing board commit");
  const log = join(home, "record-pushes");
  const fail = join(home, "interrupt");
  writeFileSync(fail, "once");
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh",
    'for last do :; done',
    'case "$1:$last" in',
    'push:*:' + RECORD_REF + ')',
    '  echo push >> "' + log + '"',
    '  if test -f "' + fail + '"; then',
    '    rm "' + fail + '"',
    ...(interrupted ? [
      '    "' + git + '" "$@" >/dev/null 2>&1 || exit 2',
      '    echo "lost acknowledgement" >&2',
      '    exit 1',
    ] : [
      '    "' + git + '" --git-dir="' + repo.origin + '" update-ref ' + RECORD_REF + " " + moved + " " + base + " || exit 2",
    ]),
    '  fi',
    '  ;;',
    'esac',
    'exec "' + git + '" "$@"',
  ].join("\n"), { mode: 0o755 });
  const count = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0;
  const prepare = () => invoke("prepareNativeJoinedHandoff", note);
  const confirm = () => invoke("confirmNativeJoinedHandoff", note);
  const first = await prepare();
  if (!first.ok) throw Error(first.reason);
  if (typeof first.value !== "string") throw Error("missing board question");
  for (const part of [base, head, JSON.stringify(note), answer.text]) expect(first.value).toContain(part);
  if (interrupted) expect(first.value).toContain("src/alpha.ts");
  expect(board()).toBe(base);
  expect(count()).toBe(0);
  question.text = first.value;
  turns.pop();
  turns.push({ ...prompt, status: "completed", items: [message, question] }, approve);
  expect((await invoke("confirmNativeJoinedHandoff", "substituted")).ok).toBeFalse();
  expect(count()).toBe(0);
  const failed = await confirm();
  expect(failed.ok).toBeFalse();
  if (interrupted) expect(failed).toMatchObject({ status: "pending-note" });
  expect(count()).toBe(1);
  retained();
  const after = board();
  if (interrupted) {
    expect(queue()).toHaveLength(1);
    expect(queue()[0]?.attempt?.commit).toBe(after);
    expect(phase()).toMatchObject({ handoff: { note, actor: { ref: { source: LOCAL_CODEX, id: sessionId } } } });
  } else {
    expect(queue()).toBeEmpty();
    expect(after).toBe(moved);
    expect(phase()).toEqual(prior);
  }
  expect((await confirm()).ok).toBeFalse();
  expect(count()).toBe(1);
  retained();
  approve.status = "interrupted";
  const next = { ...prompt, id: "next-request", items: [{ ...message, id: "second-request" }] };
  turns.push(next);
  const again = await prepare();
  if (!again.ok) throw Error(again.reason);
  if (typeof again.value !== "string") throw Error("missing second question");
  const reply = interrupted ? "Yes, reconcile and hand off" : "Yes, publish and hand off";
  expect(again.value).toContain(after);
  expect(again.value).toContain(reply);
  expect(again.value).not.toBe(first.value);
  turns.pop();
  const secondReply = { type: "text", text: reply };
  turns.push({ ...next, status: "completed", items: [...next.items, { ...question, id: "next-question", text: again.value }] },
    { id: "second-approval", status: "inProgress", items: [{ id: "approved-again", type: "userMessage", content: [secondReply] }] });
  const final = await confirm();
  if (!final.ok) throw Error(final.reason);
  expect(final.value).toMatchObject({ kind: "unopened", branch: "feat/alpha" });
  expect(queue()).toBeEmpty();
  expect(count()).toBe(interrupted ? 2 : 3);
  expect(remote("rev-list", "--count", base + ".." + board())).toBe(interrupted ? "2" : "3");
  expect(remote("rev-parse", "feat/alpha")).toBe(head);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(phase().handoff.note).toBe(note);
  expect(remote("ls-tree", RECORD_REF, "--", session)).toBe("");
  expect(repo.git("ls-remote", "origin", ref)).toBe("");
  expect(existsSync(mirror)).toBeFalse();
  expect(existsSync(join(cwd, "docs/specs/alpha/in-flight/phase-1.md"))).toBeFalse();
  if (!interrupted) await completedHandoffChecks(repo, host);
}
