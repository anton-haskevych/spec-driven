import { expect } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { pairedHandoffFixture } from "./claude-paired-handoff-fixture";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc } from "./record-factories";
import { joinedFiles, withSettings } from "./tree";

export async function checkClaudePairedProgress(repo: TestRepo, plan: "files" | "joined", runner: Runner, publish = false) {
  const { bin, invoke } = pairedHandoffFixture(repo, plan);
  const home = realpathSync(repo.root);
  const spec = "checkout";
  const branch = "feat/checkout";
  const notePath = "docs/specs/checkout/in-flight/phase-4.md";
  const phase = phaseDoc({ id: "4", handoff: { note: "Previous.\n", by: "peer", at: "2026-11-11T21:00:00Z" } });
  if (plan === "joined") {
    const phases = [phase, phaseDoc({ id: "5", needs: ["4"] })];
    joinedFiles(repo, phases, spec);
    const port = gitRecordPort(gitAt(repo.dir, runner));
    if (!port) throw Error("missing fixture origin");
    const docs = joinedDocs(spec, phases, { layout: RECORD_LAYOUT });
    const changes = Object.entries(docs).map(([path, data]) => ({ path, text: serializeDoc(data) }));
    const commit = port.commit({ kind: "absent" }, changes, "join");
    if (!commit.ok) throw Error(commit.reason);
    expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  } else repo.write(notePath, "Previous.\n");
  withSettings(repo);
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  repo.git("push", "-q", "origin", branch);
  await invoke("resume");
  if (publish) {
    repo.write("tests/checkout.ts", "export const passed = true;\n");
    repo.commitAll("work since pickup");
    repo.git("push", "-q", "origin", branch);
  }

  const tools = join(home, "candidate/skills/spec/tools");
  const child = Bun.spawn([process.execPath, "--preload", join(tools, "tests/claude-paired-progress-child.ts"),
    join(tools, "spec.ts"), "context", "-"], {
    cwd: realpathSync(repo.dir), stdin: Buffer.from("update checkout phase 4\n"),
    stdout: "pipe", stderr: "pipe", timeout: 240_000, env: {
      HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
    },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, out + err).toBe(0);
  expect(out).toContain("progress verified");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const own = legacyClaudeRef("claude-caller");
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(repo.git("ls-remote", "origin", claimRef(spec, phase.id))).toBe("");
  expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath(own))).toBe("");
  expect(remote("rev-parse", branch)).toBe(repo.git("rev-parse", "HEAD"));
  if (plan === "files") {
    expect(remote("show", "main:docs/specs/checkout/" + phase.file)).toContain("[x] work — tests/checkout.ts");
    expect(remote("show", "main:docs/specs/checkout/progress.md")).toContain("[x] Phase 4");
    expect(remote("show", "main:" + notePath)).toBe("Checkout complete.");
  } else {
    const actor = { ref: own, host: hostname() };
    expect(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath(spec, phase.id)))).toMatchObject({
      tasks: [{ done: true, doneBySession: actor }], handoff: { note: "Checkout complete.\n", actor },
    });
    expect(existsSync(join(repo.dir, notePath))).toBeFalse();
  }
}
