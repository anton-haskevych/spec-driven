import { basename } from "node:path";
import { blobVersion } from "../record/document";
import { RECORD_LAYOUT, META_PATH, RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { NativeWorkspace } from "../runtime/codex/managed";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import type { CannedRuns } from "./stub-runner";

export const lease = () => ({ ok: true, value: true } as const);

export function registryFixture(cwd: string, common: string, user = "anton") {
  const own = { source: { ...LOCAL_CODEX }, id: "controller" };
  const holder = { user, host: "mac" };
  const row = runtimeSession(own, { cwd, status: "busy" });
  const live: NativeWorkspace = {
    snapshot: { sessions: [row], coverage: [LOCAL_CODEX, CLAUDE_CODE_SOURCE].map(source => ({ source, state: "complete" })) },
    startDirs: new Map(), claudeProcesses: new Map(),
  };
  const native = { own, holder, common, refreshWorkspace: async () => ({ ok: true, value: live } as const) };
  const doc = sessionDoc({ ref: structuredClone(own), who: user, host: holder.host, tree: basename(cwd), branch: "main",
    spec: "alpha", mode: "overseer", planVersion: 1, lastWriteAt: new Date().toISOString().split(".")[0] + "Z" });
  const documents: Record<string, unknown> = {
    [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs("alpha", [phaseDoc()], { layout: RECORD_LAYOUT, owner: user, status: "active" }),
    [sessionDocPath(own)]: doc,
  };
  const texts = () => new Map(Object.entries(documents).map(([path, value]) => [path, JSON.stringify(value)]));
  const tip = "d".repeat(40);
  const board: CannedRuns = [
    [["git", "symbolic-ref", "-q", "--no-recurse", RECORD_TRACKING_REF], { code: 1 }],
    [["git", "for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", RECORD_TRACKING_REF],
      { stdout: RECORD_TRACKING_REF + "\t" + tip + "\t\n" }],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*", RECORD_REF], { stdout: tip + "\t" + RECORD_REF + "\n" }],
    [["git", "ls-tree", "-r", "-z", tip], { get stdout() {
      return [...texts()].map(([path, text]) => "100644 blob " + blobVersion(text) + "\t" + path + "\0").join("");
    } }],
    [["git", "cat-file", "--batch"], { get stdout() {
      return [...new Set(texts().values())].map(text => blobVersion(text) + " blob " + Buffer.byteLength(text) + "\n" + text + "\n").join("");
    } }],
  ];
  return { native, live, row, doc, documents, texts, board };
}
