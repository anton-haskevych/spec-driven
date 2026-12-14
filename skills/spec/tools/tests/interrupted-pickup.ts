import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { claudePort, codexPort } from "./cross-host-trial-ports";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { fixture } from "./managed-entry";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

type Host = Parameters<typeof checkHostRestart>[0];
const notePath = "docs/specs/alpha/in-flight/phase-1.md";
const note = "Continue from the recovered atomic handoff.\n";
const ref = claimRef("alpha", "1");

export async function installed(copy: WorkingCopy, runner: Runner, run: (host: Host, generation: string) => Promise<void>) {
  const tree = createTree("ip-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const origin = claimOriginKey(gitAt(copy.dir, runner));
    if (!origin.ok || !origin.value) throw Error("missing fixture origin");
    const generation = crypto.randomUUID();
    const claude = { ...assets.value, root: join(home, "claude-package") };
    const installations = [{ source: CLAUDE_CODE_SOURCE, candidate: claude }, { source: LOCAL_CODEX, candidate: assets.value }];
    copy.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value }));
    await checkInstalledRestart(copy, home, assets.value, async host => {
      writeFileSync(join(host.bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
      await run(host, generation);
    });
  } finally { tree.cleanup(); }
}

function losePublicationReply({ bin, home }: Host, origin: string) {
  const git = Bun.which("git");
  if (!git) throw Error("no fixture git");
  const log = join(home, "pushes");
  const tips = join(home, "arrived");
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh",
    'if test "$1" = "push"; then',
    '  echo "$*" >> "' + log + '"',
    '  case " $* " in',
    '    *" --atomic "*)',
    '      "' + git + '" "$@" >/dev/null 2>&1 || exit 2',
    '      "' + git + '" --git-dir="' + origin + '" show-ref > "' + tips + '" || exit 3',
    '      echo "publication response lost" >&2',
    '      exit 1;;',
    '  esac',
    'fi',
    'exec "' + git + '" "$@"',
  ].join("\n"), { mode: 0o755 });
  return { sends: () => readFileSync(log, "utf8").trim().split("\n"), observed: () => readFileSync(tips, "utf8") };
}

export async function interruptedPickup(repo: TestRepo, runner: Runner) {
  const { target: { branch } } = fixture(repo, "main");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const main = remote("rev-parse", "main");
  const sender = repo.clone("sender");
  sender.git("switch", "-q", "--track", "origin/" + branch);
  await installed(sender, runner, async host => {
    const id = "codex-" + crypto.randomUUID();
    const source = LOCAL_CODEX;
    const actor = codexPort(host, id);
    expect(await actor.orient(false)).toContain("Continue here.");
    expect(await actor.confirm(false)).toContain("Continue here.");
    const held = remote("rev-parse", ref);
    const board = remote("rev-parse", RECORD_REF);
    const mirror = join(host.cwd, claimPath);
    expect(JSON.parse(readFileSync(mirror, "utf8"))).toMatchObject({ originClaimSha: held, ref: { source, id } });
    sender.write("src/alpha.ts", "export const checked = true;\n");
    sender.commitAll("work before handoff");
    await actor.write(note);
    sender.commitAll("separate handoff note");
    const head = sender.git("rev-parse", "HEAD");
    const { sends, observed } = losePublicationReply(host, repo.origin);
    const result = actor.publish(note, false);
    const completion = await result.then(() => "closed", (cause: Error) => cause.message);
    const docs = remote("rev-parse", "main");
    const arrived = observed();
    expect(arrived).toContain(head + " refs/heads/" + branch);
    expect(arrived).toContain(docs + " refs/heads/main");
    expect(arrived).toContain(held + " " + ref);
    expect(arrived).toContain(board + " " + RECORD_REF);
    expect(remote("rev-parse", docs + "^")).toBe(main);
    expect(remote("diff", "--name-only", main, docs)).toBe(notePath);
    expect(remote("show", docs + ":" + notePath)).toBe(note.trim());
    expect(sends().filter(command => command.includes("--atomic"))).toHaveLength(1);
    expect(completion).toBe("closed");
    expect(sends().filter(command => command.includes("--force-with-lease=" + ref + ":" + held))).toHaveLength(1);
    expect(sends().filter(command => command.includes("--force-with-lease=" + RECORD_REF + ":" + board))).toHaveLength(1);
    expect(sends()).toHaveLength(3);
    expect(remote("diff", "--name-status", board, RECORD_REF)).toBe("D\t" + sessionDocPath({ source, id }));
    expect(remote("for-each-ref", ref)).toBe("");
    expect(existsSync(mirror)).toBeFalse();
    expect(sender.git("status", "--porcelain")).toBe("");
  });

  const receiver = repo.clone("receiver");
  receiver.git("switch", "-q", "--track", "origin/" + branch);
  await installed(receiver, runner, async (host, generation) => {
    const assets = inspectCandidate(join(host.home, "claude-package"));
    if (!assets.ok) throw Error(assets.reason);
    const id = "claude-" + crypto.randomUUID();
    const actor = claudePort(host, id, generation, assets.value);
    const before = refs();
    const from = receiver.git("rev-parse", "HEAD");
    expect(await actor.orient(true)).toContain(note.trim());
    expect(refs()).toBe(before);
    await actor.confirm(true);
    const synced = receiver.git("rev-parse", "HEAD");
    expect(refs()).toBe(before.replace(from, synced));
    expect(receiver.git("rev-parse", "HEAD^{tree}")).toBe(receiver.git("rev-parse", from + "^{tree}"));
    expect(await actor.orient(false)).toContain(note.trim());
    expect(await actor.confirm(false)).toContain(note.trim());
    const owner = { ref: { source: CLAUDE_CODE_SOURCE, id }, workspace: host.cwd };
    expect(JSON.parse(remote("log", "-1", "--format=%B", ref))).toMatchObject(owner);
    expect(JSON.parse(readFileSync(join(host.cwd, claimPath), "utf8"))).toMatchObject(owner);
    expect(receiver.git("status", "--porcelain")).toBe("");
  });
}
