import { expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate } from "../runtime/codex/candidate";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { pairedHandoffFixture } from "./claude-paired-handoff-fixture";
import { completedHandoffChecks } from "./completed-handoff";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { joinedDocs, phaseDoc } from "./record-factories";
import { joinedFiles, withSettings } from "./tree";

export async function checkClaudePairedJoined(repo: TestRepo, scenario: "work" | "lost" | "inventory" | "external", runner: Runner) {
  const { bin, invoke } = pairedHandoffFixture(repo, scenario);
  const spec = "checkout";
  const branch = "feat/checkout";
  const phase = phaseDoc({ id: "4", handoff: { note: "Previous.\n", by: "peer", at: "2026-11-11T21:00:00Z" } });
  joinedFiles(repo, [phase], spec);
  withSettings(repo);
  repo.commitAll("joined phase");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  repo.git("push", "-q", "origin", branch);
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing fixture origin");
  const docs = joinedDocs(spec, [phase], { layout: RECORD_LAYOUT });
  const files = Object.entries(docs).map(([path, data]) => ({ path, text: serializeDoc(data) }));
  const commit = port.commit({ kind: "absent" }, files, "join");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");

  mkdirSync(join(repo.dir, ".git/spec-board/claims"), { recursive: true });
  await invoke("resume");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const base = remote("rev-parse", RECORD_REF);
  const original = remote("rev-parse", branch);
  const mirror = join(repo.dir, ".git/spec-board/claims/checkout#4.json");
  const bytes = readFileSync(mirror, "utf8");
  const claim = claimRef(spec, phase.id);
  const held = remote("rev-parse", claim);
  const own = legacyClaudeRef("claude-caller");
  const session = sessionDocPath(own);
  const path = phaseDocPath(spec, phase.id);
  const queued = () => listOutbox(outboxDir(join(repo.dir, ".git")));
  const note = "Checkout complete. Verify the tests.\n";
  const verifyNote = (tip: string) => {
    expect(remote("rev-parse", tip + "^")).toBe(base);
    expect(JSON.parse(remote("show", tip + ":" + path))).toMatchObject({
      handoff: { note, by: own.id, actor: { ref: own, host: hostname() } },
    });
  };
  if (scenario !== "lost") {
    repo.write("src/checkout.ts", "export const done = true;");
    repo.commitAll("work after pickup");
  } else {
    const git = Bun.which("git");
    if (!git) throw Error("missing fixture git");
    writeFileSync(join(bin, "git"), [
      "#!/bin/sh", "for last do :; done", 'case "$1:$last" in',
      "push:*:" + RECORD_REF + ")",
      '  if test ! -f "$HOME/lost"; then',
      '    "' + git + '" "$@" >/dev/null 2>&1 || exit 2',
      '    echo lost > "$HOME/lost"', '    echo "lost acknowledgement" >&2', "    exit 1",
      "  fi", "  ;;", "esac", 'exec "' + git + '" "$@"',
    ].join("\n"), { mode: 0o755 });
  }
  const head = repo.git("rev-parse", "HEAD");
  if (scenario === "inventory" || scenario === "external") {
    writeFileSync(join(repo.origin, "hooks/pre-receive"), "#!/bin/sh\ncat >> attempts\n", { mode: 0o755, flag: "wx" });
  }
  await invoke("publish");
  if (scenario === "inventory") {
    const tip = remote("rev-parse", RECORD_REF);
    verifyNote(tip);
    expect(readFileSync(join(repo.origin, "attempts"), "utf8")).toBe(`${base} ${tip} ${RECORD_REF}\n`);
    expect(queued()).toBeEmpty();
    expect(remote("rev-parse", claim)).toBe(held);
    expect(readFileSync(mirror, "utf8")).toBe(bytes);
    expect(remote("rev-parse", branch)).toBe(original);
    expect(remote("show", RECORD_REF + ":" + session)).toContain(own.id);
    return;
  }
  if (scenario === "lost") {
    const tip = remote("rev-parse", RECORD_REF);
    verifyNote(tip);
    expect(queued()).toHaveLength(1);
    expect(queued()[0]?.attempt?.commit).toBe(tip);
    expect(remote("rev-parse", claim)).toBe(held);
    expect(readFileSync(mirror, "utf8")).toBe(bytes);
    expect(remote("rev-parse", branch)).toBe(original);
    expect(remote("show", tip + ":" + session)).toContain(own.id);
    await invoke("reconcile");
    expect(remote("rev-parse", RECORD_REF + "^")).toBe(tip);
  }
  verifyNote(remote("rev-parse", RECORD_REF + "^"));
  expect(queued()).toBeEmpty();
  expect(remote("rev-parse", branch)).toBe(head);
  expect(remote("rev-parse", "main")).toBe(original);
  expect(remote("ls-tree", RECORD_REF, "--", session)).toBe("");
  expect(repo.git("ls-remote", "origin", claim)).toBe("");
  expect(existsSync(mirror)).toBeFalse();
  expect(existsSync(join(repo.dir, "docs/specs/checkout/in-flight/phase-4.md"))).toBeFalse();
  expect(repo.git("status", "--porcelain")).toBe("");
  if (scenario === "external") {
    const attempts = readFileSync(join(repo.origin, "attempts"), "utf8").trim().split("\n");
    expect(attempts.filter(line => line.endsWith(" refs/heads/" + branch))).toEqual([`${original} ${head} refs/heads/${branch}`]);
    expect(attempts.filter(line => line.endsWith(" " + RECORD_REF))).toHaveLength(2);
    return;
  }
  const home = join(realpathSync(repo.root), "next");
  mkdirSync(home);
  const root = join(home, "codex-package");
  renameSync(join(repo.root, "candidate"), join(home, "old-claude"));
  renameSync(join(repo.root, "peer-package"), root);
  appendFileSync(join(root, "skills/spec/SKILL.md"), "\nUpdated fixture.\n");
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  expect(readFileSync(join(repo.dir, ".git/spec-board/writer-floor.json"), "utf8")).not.toContain(assets.value.revision);
  await checkInstalledRestart(repo, home, assets.value, host => completedHandoffChecks(repo, { ...host, root }, "joined", own.id));
}
