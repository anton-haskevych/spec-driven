import { pushVerifiedRecord } from "../../record/verified-push";
import { lstatSync, readdirSync } from "node:fs";
import { fullCommit } from "../../core/commit";
import { systemGitSeams, type GitSeams } from "../../core/git-seams";
import type { TipRead } from "../../core/land-on-ref";
import { outboxDir } from "../../record/outbox";

export function clearQueue(common: string) {
  const dir = outboxDir(common);
  const info = lstatSync(dir, { throwIfNoEntry: false });
  return !info || info.isDirectory() && readdirSync(dir).length === 0;
}

export function approvedFieldTip(common: string, sha: string): GitSeams {
  const changed = { kind: "failed", reason: "The approved board or queue changed. Refresh the field preview." } as const;
  const pinned = (tip: TipRead) => tip.kind === "at" && tip.sha === sha && clearQueue(common) ? tip : changed;
  return { recordPorts(git) {
    if (!fullCommit(sha) || !clearQueue(common)) return;
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return;
    const { read, port } = ports;
    return {
      read: { ...read, fetchTip: () => pinned(read.fetchTip()) },
      port: {
        ...port,
        fetchTip: () => pinned(port.fetchTip()),
        commit(base, changes, message) {
          return pinned(base).kind === "at" ? port.commit(base, changes, message) : { ok: false, reason: changed.reason };
        },
        push: (commit, lease) => lease.kind === "at" && lease.sha === sha ? pushVerifiedRecord(port, commit, lease) : changed,
      },
    };
  } };
}
