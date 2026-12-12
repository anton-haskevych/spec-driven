import { lstatSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { validClaimSha } from "../claims/remote-documents";
import type { Holder } from "../claims/remote-payload";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";

export interface ReleaseScope {
  cwd: string;
  common: string;
  holder: Holder;
  revision: string;
  operation: { generation: string };
  originKey: string;
}

export function readReceipt(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) throw Error("unsafe claim receipt");
  return readIfPresent(path);
}

export function historyDirectory(common: string) {
  const dir = join(common, "spec-driven-native-claim-history");
  const entry = lstatSync(dir, { throwIfNoEntry: false });
  if (entry && !entry.isDirectory()) throw Error("unsafe claim history");
  return dir;
}

export function releaseArchive(scope: ReleaseScope, name: string, receipt: string) {
  const { cwd, common, holder, revision, operation, originKey } = scope;
  const row = parseJson(receipt);
  if (!/^native-claim-[a-f0-9]{64}\.json$/.test(name)
    || !isRecord(row) || typeof row.sha !== "string" || !validClaimSha(row.sha)
    || typeof row.mirror !== "string" || !/^[a-f0-9]{64}$/.test(row.mirror)
    || row.mirror === Bun.CryptoHasher.hash("sha256", "null", "hex")
    || typeof row.checksum !== "string" || !/^[a-f0-9]{64}$/.test(row.checksum)
    || receipt !== JSON.stringify({ schema: 1, sha: row.sha, mirror: row.mirror, checksum: row.checksum }))
    throw Error("invalid release receipt");
  const binding = ["release", name, receipt, cwd, common, holder.user, holder.host, revision, operation.generation, originKey];
  const completed = Bun.CryptoHasher.hash("sha256", JSON.stringify(binding), "hex");
  return JSON.stringify({ schema: 3, receipt, completed });
}

export function archivedRelease(scope: ReleaseScope, name: string, archive: string) {
  const row = parseJson(archive);
  if (!isRecord(row) || typeof row.receipt !== "string" || archive !== releaseArchive(scope, name, row.receipt))
    throw Error("unverified release archive");
  return row.receipt;
}
