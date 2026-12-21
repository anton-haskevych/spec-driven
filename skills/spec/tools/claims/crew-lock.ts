import { linkSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { writerInstance } from "../core/writer-instance";
import { systemRunner } from "../core/run";
import { psProcStarts } from "../sessions/proc-starts";

export function crewLockPath(file: string) {
  return /\/crew\/briefs\/pickup-[a-f0-9]{64}\.message$/.test(file)
    || /\/crew\/(?:reservations\.json|run(?:-[^/]+)?\.md)$/.test(file)
    || /^(?:crew-capacity(?:-fifo|\.lock)?|slot-queue\.json|enrolling\.json|coordinator-start|coordinator\.json|crew-members\.json(?:\.current)?|controller-run(?:-.+)?\.md\.pid)$/.test(basename(file));
}

const physical = (path: string) => writerInstance(path).slice(0, 3);
let started: string | undefined;

function dead(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 2 || pid === process.pid) return false;
  try { process.kill(pid, 0); return false; }
  catch (e) { return e instanceof Error && "code" in e && e.code === "ESRCH"; }
}

function matches(path: string, bytes: string, instance: string[]) {
  try {
    return lstatSync(path).nlink === 1 && isDeepStrictEqual(physical(path), instance) && readFileSync(path, "utf8") === bytes;
  } catch { return false; }
}

function reclaim(path: string) {
  try {
    if (!lstatSync(path).isFile()) return false;
    const bytes = readFileSync(path, "utf8");
    const lock = JSON.parse(bytes);
    if (lock?.host !== hostname() || lock.path !== path || !Number.isFinite(Date.parse(lock.started))
      || !/^[a-f0-9-]{36}$/.test(lock.nonce) || !dead(lock.pid) || !matches(path, bytes, lock.instance)) return false;
    const recovery = path + ".recover";
    writeFileSync(recovery, lock.nonce, { flag: "wx" });
    try {
      if (!dead(lock.pid) || !matches(path, bytes, lock.instance) || readFileSync(recovery, "utf8") !== lock.nonce) return false;
      unlinkSync(path);
      return true;
    } finally {
      if (readFileSync(recovery, "utf8") === lock.nonce) unlinkSync(recovery);
    }
  } catch { return false; }
}

// Include the acquisition inode before publishing the token. Replaying even
// identical bytes in a replacement lock is insufficient evidence of ownership.
export function crewLock(path: string) {
  started ??= psProcStarts(systemRunner)([process.pid]).get(process.pid)?.[0];
  if (!started) return;
  const nonce = crypto.randomUUID();
  const temp = path + ".tmp-" + nonce;
  writeFileSync(temp, "", { flag: "wx", mode: 0o600 });
  try {
    const instance = physical(temp);
    const bytes = JSON.stringify({ host: hostname(), path, started, pid: process.pid, nonce, instance });
    writeFileSync(temp, bytes);
    try { linkSync(temp, path); }
    catch {
      if (!reclaim(path)) return;
      try { linkSync(temp, path); } catch { return; }
    }
    const current = () => matches(path, bytes, instance);
    return { current, release() { if (current()) unlinkSync(path); } };
  } finally { unlinkSync(temp); }
}
