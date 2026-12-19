import type { Runner } from "../core/run";

export function publicationToken(owner: string, publish: string, evidence: string) {
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify([owner, publish, evidence]), "hex");
  return [owner, publish, digest].join(":");
}

export function deadPublisher(token: string, runner: Runner) {
  const match = /^publish-([1-9]\d*)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(token);
  if (!match) return false;
  const pid = Number(match[1]);
  if (!Number.isInteger(pid) || pid <= 1 || pid > 0x7fffffff) return false;
  const listed = runner.run(["ps", "-o", "pid=,lstart=", "-p", String(pid)], { timeoutMs: 5000 });
  if (listed.code !== 1 || listed.stdout.trim() || listed.stderr.trim()) return false;
  try { process.kill(pid, 0); return false; }
  catch (error) { return error instanceof Error && "code" in error && error.code === "ESRCH"; }
}
