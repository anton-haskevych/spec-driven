import { dlopen, ptr } from "bun:ffi";
import { realpathSync } from "node:fs";

export interface GroupLeader {
  pid: number;
  group: number;
  start: string;
  parent: string;
  executable: string;
}

export interface WorkerGroups {
  pid: number;
  parent(): string | undefined;
  leader(pid: number): GroupLeader | undefined;
  members(group: number): "present" | "empty" | undefined;
}

export function processId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 1 && value <= 0x7fffffff;
}

// Darwin proc_bsdinfo (64-bit), including microsecond creation time. No
// environment or argument buffers, and no process-name based discovery.
function identity(pid: number) {
  if (process.platform !== "darwin" || !processId(pid)) return;
  const lib = dlopen("/usr/lib/libSystem.B.dylib", {
    proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
  });
  try {
    const info = Buffer.alloc(136);
    if (lib.symbols.proc_pidinfo(pid, 3, 0n, ptr(info), info.length) !== info.length
      || info.readUInt32LE(12) !== pid) return;
    const start = info.readBigUInt64LE(120) + "." + info.readBigUInt64LE(128);
    if (!info.readBigUInt64LE(120) || info.readBigUInt64LE(128) >= 1000000n) return;
    return { pid, ppid: info.readUInt32LE(16), group: info.readUInt32LE(100), start };
  } finally { lib.close(); }
}

function executablePath(pid: number) {
  const lib = dlopen("/usr/lib/libSystem.B.dylib", {
    proc_pidpath: { args: ["i32", "ptr", "u32"], returns: "i32" },
  });
  try {
    const path = Buffer.alloc(4096);
    const size = lib.symbols.proc_pidpath(pid, ptr(path), path.length);
    if (size > 0 && size < path.length) return realpathSync.native(path.toString("utf8", 0, size));
  } finally { lib.close(); }
}

function parent(pid: number) {
  const row = identity(pid);
  if (row) return JSON.stringify(row);
}

function leader(pid: number) {
  const first = identity(pid);
  if (!first || first.group !== pid || first.ppid !== process.ppid) return;
  const executable = executablePath(pid);
  if (!executable || executable !== realpathSync.native(process.execPath)) return;
  const observed = parent(first.ppid);
  if (!observed || JSON.stringify(first) !== JSON.stringify(identity(pid))) return;
  return { pid, group: pid, start: first.start, executable, parent: observed };
}

// KERN_PROC_PGRP with a non-null buffer. A sizing-only call includes
// allocation slack. Overflow, interruption and permission errors stay unknown.
function members(group: number) {
  if (process.platform !== "darwin" || !processId(group)) return;
  const lib = dlopen("/usr/lib/libSystem.B.dylib", {
    sysctl: { args: ["ptr", "u32", "ptr", "ptr", "ptr", "u64"], returns: "i32" },
  });
  try {
    const mib = new Int32Array([1, 14, 2, group]);
    const buffer = Buffer.alloc(65536);
    const length = new BigUint64Array([BigInt(buffer.length)]);
    if (lib.symbols.sysctl(ptr(mib), mib.length, ptr(buffer), ptr(length), null, 0n) !== 0) return;
    return length[0] === 0n ? "empty" as const : "present" as const;
  } finally { lib.close(); }
}

export const nativeWorkerGroups: WorkerGroups = { pid: process.pid, parent: () => parent(process.ppid), leader, members };
