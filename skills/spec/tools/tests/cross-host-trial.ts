import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { RuntimeId } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { claudePort, codexPort } from "./cross-host-trial-ports";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { fixture } from "./managed-entry";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { joinedFixture } from "./shared-handoff";
import { createTree } from "./tree";

type Scenario = "branch" | "main" | "joined";
const path = "docs/specs/alpha/in-flight/phase-1.md";
const phase = phaseDocPath("alpha", "1");
const claim = claimRef("alpha", "1");

// Only origin carries state across legs. Create each receiver after its sender closes.
export async function crossHostTrial(repo: TestRepo, runner: Runner, scenario: Scenario) {
  const joined = scenario === "joined";
  const { target } = joined ? joinedFixture(repo, runner) : fixture(repo, scenario);
  const { branch } = target;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => repo.git("ls-remote", "origin");
  const board = () => remote("rev-parse", RECORD_REF);
  const firstMain = remote("rev-parse", "main");
  let incoming = joined ? "Previous." : "Continue here.";
  const route: RuntimeId[] = joined ? ["claude", "codex", "claude", "codex"]
    : scenario === "main" ? ["codex", "claude", "codex"] : ["claude", "codex", "claude"];
  for (const [index, runtime] of route.entries()) {
    const copy = repo.clone("receiver-" + index);
    copy.git("switch", "-q", "--track", "origin/" + branch);
    const original = remote("rev-parse", branch);
    expect(copy.git("rev-parse", "HEAD")).toBe(original);
    const tree = createTree("ct-");
    try {
      const home = realpathSync(tree.root);
      const root = join(home, "codex-package");
      copyCandidateFiles(root);
      const assets = inspectCandidate(root);
      if (!assets.ok) throw Error(assets.reason);
      const session = runtime + "-" + crypto.randomUUID();
      const own = { source: runtime === "claude" ? CLAUDE_CODE_SOURCE : LOCAL_CODEX, id: session };
      const note = "Continue work from " + session + ".\n";
      const origin = claimOriginKey(gitAt(copy.dir, runner));
      if (!origin.ok || !origin.value) throw Error("missing fixture origin");
      await checkInstalledRestart(copy, home, assets.value, async host => {
        const { cwd, bin } = host;
        writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
        const claude = { ...assets.value, root: join(home, "claude-package") };
        const installations = [{ source: CLAUDE_CODE_SOURCE, candidate: claude }, { source: LOCAL_CODEX, candidate: assets.value }];
        const generation = crypto.randomUUID();
        copy.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
        const port = runtime === "claude" ? claudePort(host, session, generation, claude) : codexPort(host, session);
        const mirror = join(cwd, claimPath);
        const released = () => {
          expect(remote("for-each-ref", "--format=%(refname)", CLAIM_REFS)).toBe("");
          expect(existsSync(mirror)).toBeFalse();
          expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
          expect(listOutbox(outboxDir(join(cwd, ".git")))).toBeEmpty();
          expect(copy.git("status", "--porcelain")).toBe("");
          const record = repo.git("ls-remote", "origin", RECORD_REF);
          if (scenario === "branch") expect(record).toBe("");
          if (record) expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
        };
        const orient = async (sync: boolean) => {
          const before = refs();
          const pack = await port.orient(sync);
          expect(pack).toContain("Stage A");
          expect(pack).toContain(incoming);
          expect(refs()).toBe(before);
          released();
        };
        const main = remote("rev-parse", "main");
        if (scenario === "main" && index > 0) {
          await orient(true);
          const before = refs();
          await port.confirm(true);
          const synced = copy.git("rev-parse", "HEAD");
          expect(synced).not.toBe(original);
          expect(refs()).toBe(before.replace(original, synced));
          expect(copy.git("rev-parse", "HEAD^{tree}")).toBe(copy.git("rev-parse", original + "^{tree}"));
          expect(copy.git("merge-base", main, synced)).toBe(main);
          released();
        }
        await orient(false);
        if (index === route.length - 1) return;
        expect(await port.confirm(false)).toContain(incoming);
        const owner = { ref: own, workspace: cwd, holder: { host: hostname() } };
        expect(JSON.parse(readFileSync(mirror, "utf8"))).toMatchObject(owner);
        expect(JSON.parse(remote("log", "-1", "--format=%B", claim))).toMatchObject(owner);
        if (scenario !== "branch") {
          const registration = JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(own)));
          expect(registration).toMatchObject({ ref: own, host: hostname() });
        }
        const held = refs();
        copy.write("src/alpha.ts", "export const chunk = " + index + ";\n");
        copy.commitAll("work in " + session);
        if (!joined) {
          await port.write(note);
          expect(copy.git("status", "--porcelain")).toBe("M " + path);
          expect(readFileSync(join(cwd, path), "utf8")).toBe(note);
          copy.commitAll("phase note");
        }
        expect(refs()).toBe(held);
        const head = copy.git("rev-parse", "HEAD");
        const prior = joined ? board() : undefined;
        await port.publish(note, joined);
        expect(remote("rev-parse", branch)).toBe(head);
        expect(copy.git("rev-parse", "HEAD")).toBe(head);
        if (prior !== undefined) {
          expect(remote("rev-parse", board() + "^^")).toBe(prior);
          expect(JSON.parse(remote("show", RECORD_REF + ":" + phase))).toMatchObject({
            handoff: { note, by: session, actor: { ref: own, host: hostname() } },
          });
          expect(remote("ls-tree", branch, "--", path)).toBe("");
        } else {
          expect(remote("show", branch + ":" + path)).toBe(note.trim());
        }
        if (scenario === "main") {
          expect(remote("diff", "--name-only", main, "main")).toBe(path);
          expect(remote("show", "main:" + path)).toBe(note.trim());
        } else expect(remote("rev-parse", "main")).toBe(firstMain);
        if (scenario !== "branch") expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
        released();
        incoming = note.trim();
      });
    } finally { tree.cleanup(); }
  }
}

export function crossHostChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  describe.each(["branch", "main", "joined"] as const)("cross-host trial %s", scenario => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("spec-trial-"); });
    afterAll(() => repo?.cleanup());
    test("each private host receives the other's published note and releases ownership",
      () => crossHostTrial(repo, runner, scenario), 600_000);
  });
}
