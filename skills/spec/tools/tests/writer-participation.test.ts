import { expect, test } from "bun:test";
import type { WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { sessionKey } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { writerParticipation, type WriterParticipationInput } from "../runtime/writer-participation";
import { sessionDoc } from "./record-factories";
import { claimDocument, claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const holder = { host: "laptop", user: "owner" };
const peer = { source: claudeSource, id: claimant.id };
const revisionAtLoad = "sha256:" + "a".repeat(64);
const ownLoad = { kind: "codex-skill", path: "/cache/skills/spec/SKILL.md", revisionAtLoad } as const;
const peerLoad = { kind: "claude-init", path: "/plugin", revisionAtLoad } as const;
type Selection = WriterSourceEvidence["sessions"][number];

function fixture(cwd = "/repo/subdir", loaded: Selection["loaded"] = "not-participating") {
  const selection: Selection = { ref: peer, cwd, loaded };
  const claude: WriterSourceEvidence = {
    source: claudeSource, cwd: "/repo", state: "complete", installations: [], sessions: [selection],
  };
  const codex: WriterSourceEvidence = {
    ...claude, source: codexSource, sessions: [{ ref: claimant, cwd: "/repo", loaded: [ownLoad] }],
  };
  const directories = new Map([["/repo", "/repo"], [cwd, cwd]]);
  const startDirs = new Map<string, string>();
  const input: WriterParticipationInput = {
    own: claimant, holder, currentPath: "/repo", protectedWorkspaces: [{ path: "/repo" }, { path: "/linked" }],
    physicalDirectories: directories, startDirs, documents: [], remoteDocuments: [], activeRegistrations: [], localJobs: [],
    hosts: [claude, codex], snapshot: {
      coverage: [codexSource, claudeSource].map((source) => ({ source, state: "complete" })),
      sessions: [runtimeSession(), runtimeSession(peer, { cwd })],
    },
  };
  return { input, claude, codex, selection, directories, startDirs };
}

const selfOnly = { ok: true, value: new Map([[sessionKey(claimant), "/repo"]]) } as const;

test("unrelated chats need no package evidence, including prefix neighbours", () => {
  const { input, claude } = fixture("/repo-other");
  claude.sessions = [];
  expect(writerParticipation(input)).toEqual(selfOnly);
  expect(input.snapshot.sessions).toHaveLength(2);
});

test("stale selections reach the package check only for project writers", () => {
  const { input } = fixture("/other", [{ ...peerLoad, revisionAtLoad: "sha256:" + "0".repeat(64) }]);
  expect(writerParticipation(input)).toEqual(selfOnly);
  input.localJobs = [peer];
  expect(writerParticipation(input)).toEqual({ ok: true, value: new Map([...selfOnly.value, [sessionKey(peer), "/other"]]) });
});

test("ordinary chats in a project need affirmative exclusion, including linked, nested and aliased paths", () => {
  for (const cwd of ["/repo", "/linked/nested", "/alias"]) {
    const { input, claude, directories, selection } = fixture(cwd);
    if (cwd === "/alias") directories.set(cwd, "/linked");
    expect(writerParticipation(input)).toEqual(selfOnly);
    selection.loaded = [peerLoad];
    expect(writerParticipation(input)).toEqual({ ok: true, value: new Map([...selfOnly.value, [sessionKey(peer), cwd]]) });
    claude.sessions = [];
    expect(writerParticipation(input).ok).toBeFalse();
  }
});

test("known project start directories keep moved sessions in scope", () => {
  const { input, claude, directories, startDirs } = fixture("/other");
  claude.sessions = [];
  startDirs.set(sessionKey(peer), "/start");
  expect(writerParticipation(input).ok).toBeFalse();
  directories.set("/start", "/linked");
  expect(writerParticipation(input).ok).toBeFalse();
});

const attached: Partial<WriterParticipationInput>[] = [
  { documents: [claimDocument({ ref: peer })] },
  { remoteDocuments: [{ document: claimDocument({ ref: peer }), holder, sha: "a".repeat(40) }] },
  { activeRegistrations: [sessionDoc({ ref: peer, host: "LAPTOP" })] },
  { localJobs: [peer] },
];

test("a moved idle claimant, registered client or job cannot opt out even with native exclusion", () => {
  for (const evidence of attached) {
    const { input, selection, claude } = fixture("/other");
    const check = () => writerParticipation({ ...input, ...evidence });
    expect(check().ok).toBeFalse();
    selection.loaded = [peerLoad];
    expect(check()).toEqual({ ok: true, value: new Map([...selfOnly.value, [sessionKey(peer), "/other"]]) });
    claude.sessions = [];
    expect(check().ok).toBeFalse();
  }
});

test("registration and origin namesakes on other machines or holders grant no local participation", () => {
  const { input } = fixture();
  input.activeRegistrations = [sessionDoc({ host: "elsewhere", ref: peer })];
  input.remoteDocuments = [{ holder: { ...holder, user: "other" }, document: claimDocument({ ref: peer }), sha: "b".repeat(40) }];
  expect(writerParticipation(input)).toEqual(selfOnly);
});

test("complete absence can leave a dormant claim, never an explicitly active client or unresolved job", () => {
  const { input, claude } = fixture();
  input.snapshot.sessions = [runtimeSession()];
  claude.sessions = [];
  for (const evidence of attached) {
    expect(writerParticipation({ ...input, ...evidence }).ok).toBe(!!(evidence.documents || evidence.remoteDocuments));
  }
  const other: SessionRef = { ...peer, source: otherCodexSource };
  expect(writerParticipation({ ...input, documents: [claimDocument({ ref: other })] }).ok).toBeFalse();
});

test("native rows must match live source, identity and directory once, with a single selection per writer", () => {
  const cases: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => f.selection.ref = claimant,
    (f) => f.selection.ref = { ...peer, id: "absent" },
    (f) => f.selection.cwd = "/elsewhere",
    (f) => f.claude.sessions = [f.selection, f.selection],
    (f) => f.selection.loaded = [],
    (f) => f.selection.loaded = [peerLoad, peerLoad],
    (f) => f.codex.sessions = [{ ref: claimant, cwd: "/repo", loaded: "not-participating" }],
    (f) => f.input.snapshot.sessions = [...f.input.snapshot.sessions, runtimeSession()],
    (f) => f.input.snapshot.sessions = [runtimeSession(claimant, { parent: claimant }), runtimeSession(peer)],
    (f) => f.input.snapshot.sessions = [runtimeSession(claimant, { continuation: claimant }), runtimeSession(peer)],
  ];
  for (const change of cases) {
    const f = fixture("/repo");
    change(f);
    expect(writerParticipation(f.input).ok, String(change)).toBeFalse();
  }
});

test("ambiguous workspace, incomplete coverage or missing host evidence refuses classification", () => {
  const cases: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => f.directories.delete("/repo/subdir"),
    (f) => f.directories.set("/repo/subdir", "/other/../repo"),
    (f) => f.input.protectedWorkspaces = [{ path: "/linked" }],
    (f) => f.input.protectedWorkspaces = [{ path: "/repo" }, { path: "/repo" }],
    (f) => f.input.holder = { ...holder, host: "" },
    (f) => f.input.activeRegistrations = [{ host: " ", ref: peer }],
    (f) => f.input.localJobs = [{ source: otherCodexSource, id: peer.id }],
    (f) => f.input.snapshot.coverage = [{ source: codexSource, state: "complete" }],
    (f) => f.input.snapshot.coverage = [...f.input.snapshot.coverage, { source: codexSource, state: "complete" }],
    (f) => f.input.snapshot.coverage = [{ source: codexSource, state: "complete" }, { source: claudeSource, state: "verified-absent" }],
    (f) => f.claude.state = "partial",
    (f) => f.claude.cwd = "/linked",
    (f) => f.input.hosts = [f.codex, f.codex],
  ];
  for (const change of cases) {
    const f = fixture();
    change(f);
    expect(writerParticipation(f.input).ok, String(change)).toBeFalse();
  }
});
