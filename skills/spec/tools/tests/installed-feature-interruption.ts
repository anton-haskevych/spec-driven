import { existsSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { decodeRemoteClaimDocument } from "../claims/remote-documents";
import { claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { noteBody } from "../core/handoff-note";
import { phaseInFlightFile } from "../core/in-flight";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { isSpecDocPath, resolveSpec } from "../core/spec-folders";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { loadSettings } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { entryFile, readEntry } from "../runtime/codex/managed-entry-intent";
import { fileCommits } from "../runtime/codex/shared-handoff-scope";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import { project, ProofRefusal } from "./installed-file-proof-catalogs";
import { joinedTarget } from "./installed-joined-target";

export function interruptFeature(root: string, key: string, spec: string, phase: string, joined?: { note: string; claude?: SessionRef }) {
  const bound = project(root);
  const { cwd, git, origin } = bound;
  const bare = gitAt(origin, systemRunner);
  const self = joined?.claude ? { ok: true, value: joined.claude } as const
    : resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  const folder = resolveSpec(cwd, spec);
  const docs = joined ? "main" : "branch";
  if (!self.ok || typeof folder === "string" || loadSettings(cwd).docs !== docs) return;
  const snapshot = joined && joinedTarget(bound, { spec, phase });
  if (joined && (!snapshot || !noteBody(joined.note) || snapshot.handoff.note === joined.note)) return;
  const path = relative(cwd, join(folder.dir, phaseInFlightFile(phase)));
  const entry = entryFile(git, self.value, { spec, phase });
  if (!entry.ok || !isSpecDocPath(path)) return;
  const file = entry.value;
  const attempt = file + ".handoff";
  const state = join(cwd, ".git/spec-board");
  const lock = join(state, "workspace.lock");
  const mirror = claimFile(join(state, "claims"), spec, phase);
  const local = readEntry(mirror);
  const saved = parseJson(readEntry(file) ?? "");
  const tip = (ref: string) => {
    const value = bare.out(["--no-replace-objects", "rev-parse", "--verify", ref]);
    if (value.ok && fullCommit(value.value)) return value.value;
  };
  const main = tip("refs/heads/main");
  const claim = claimRef(spec, phase);
  const lease = tip(claim);
  const ref = git.out(["symbolic-ref", "-q", "HEAD"]);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!local || !main || !lease || !ref.ok || !ref.value.startsWith("refs/heads/") || ref.value === "refs/heads/main"
    || !head.ok || !fullCommit(head.value) || readEntry(attempt) !== undefined || readEntry(file + ".ticks") !== undefined
    || !isRecord(saved) || saved.mode !== "resume" || saved.stage !== "claim" || saved.cwd !== cwd
    || !isDeepStrictEqual(saved.own, self.value) || !isRecord(saved.target) || !isRecord(saved.resume)
    || saved.resume.plan !== (joined ? "joined" : "files") || saved.resume.main !== main || saved.resume.originKey !== key
    || (joined ? typeof saved.resume.recordHead !== "string" || !fullCommit(saved.resume.recordHead) : saved.resume.recordHead !== null)) return;
  const branch = ref.value.slice("refs/heads/".length);
  const from = tip(ref.value);
  if (!from || saved.target.head !== from || saved.target.branch !== branch || saved.target.docs !== docs
    || saved.target.spec !== spec || saved.target.phase !== phase || saved.target.fresh) return;
  const message = bare.out(["--no-replace-objects", "log", "-1", "--format=%B", lease]);
  const held = message.ok && decodeRemoteClaimDocument(message.value, lease);
  if (!held || !held.ok || !isDeepStrictEqual(held.value.document.claim.ref, self.value)
    || held.value.document.claim.workspace !== cwd || held.value.document.claim.branch !== branch) return;
  const commits = fileCommits(git, from, head.value, joined ? undefined : path);
  if (!commits?.length) return;
  let body: string | undefined;
  if (!joined) {
    const note = git.run(["--no-replace-objects", "cat-file", "blob", head.value + ":" + path]);
    const prior = git.run(["--no-replace-objects", "cat-file", "blob", from + ":" + path]);
    if (commits.length !== 2 || note.code || note.stderr || !noteBody(note.stdout) || prior.code || prior.stderr
      || prior.stdout === note.stdout || readEntry(join(cwd, path)) !== note.stdout) return;
    body = note.stdout;
  }
  const isolated = () => {
    const checked = project(root);
    const push = git.out(["remote", "get-url", "--push", "--all", "origin"]);
    return checked.cwd === cwd && checked.key === key && checked.origin === origin && push.ok
      && !push.value.includes("\n") && realpathSync(push.value) === origin;
  };
  const current = () => {
    const board = bare.out(["for-each-ref", "--format=%(objectname)", RECORD_REF]);
    return isolated() && board.ok && (joined ? fullCommit(board.value) : !board.value)
      && tip(claim) === lease && tip("refs/heads/main") === main && readEntry(mirror) === local;
  };
  const joinedNote = () => {
    const now = joinedTarget(bound, { spec, phase });
    if (!now || !snapshot || now.handoff.note !== joined?.note || !isDeepStrictEqual(now.handoff.actor?.ref, self.value)
      || now.handoff.actor?.host !== held.value.holder.host) return;
    const parent = bare.out(["--no-replace-objects", "show", "-s", "--format=%P", now.tip]);
    const session = bare.out(["--no-replace-objects", "cat-file", "blob", now.tip + ":" + sessionDocPath(self.value)]);
    const registered = session.ok && parseJson(session.value);
    if (parent.ok && parent.value === snapshot.tip && isRecord(registered) && registered.spec === spec
      && registered.branch === branch && isDeepStrictEqual(registered.ref, self.value)) return now.tip;
  };
  if (!current()) return;
  const refspec = head.value + ":" + ref.value;
  const command = ["git", "push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no",
    "--force-with-lease=" + ref.value + ":" + from, "origin", refspec];
  const run = systemRunner.run.bind(systemRunner);
  let accepted = false;
  let board: string | undefined;
  systemRunner.run = (argv, options) => {
    if (argv[0] !== "git" || argv[1] !== "push") return run(argv, options);
    if (joined && !argv.includes("--atomic") && isolated()) return run(argv, options);
    if (accepted || !isDeepStrictEqual(argv, command) || options?.cwd !== cwd || !current() || tip(ref.value) !== from
      || !readEntry(attempt) || !existsSync(lock)) throw new ProofRefusal("Unexpected feature publication.");
    if (joined && !(board = joinedNote())) throw new ProofRefusal("Expected this writer’s joined note and registration.");
    const sent = run(argv, options);
    if (sent.code || !sent.stdout.split("\n").some(line => line.startsWith(" \t" + refspec + "\t"))) return sent;
    const landed = joined ? undefined : bare.run(["--no-replace-objects", "cat-file", "blob", head.value + ":" + path]);
    if (!current() || tip(ref.value) !== head.value || (joined ? joinedNote() !== board : !landed || landed.code || landed.stderr || landed.stdout !== body))
      throw new ProofRefusal("Cannot confirm the exact published feature and note.");
    accepted = true;
    return { code: 1, stdout: "", stderr: "Controlled loss of the accepted feature response." };
  };
  return () => accepted && !existsSync(lock) && (joined ? isolated() : current()) && tip(ref.value) === head.value && !!readEntry(attempt)
    ? { branch, head: head.value, work: commits[0]!.sha, note: joined ? phaseDocPath(spec, phase) : path, board } : undefined;
}
