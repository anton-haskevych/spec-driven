import type { Env } from "../../core/env";
import { readTextIfExists } from "../../core/files";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { join } from "node:path";
import { resolveIdentity } from "../resolve-identity";
import { LOCAL_CODEX as SOURCE, type SessionRef } from "../sessions";
import type { CandidateAssets } from "../package/candidate";
import type { connectPickup } from "./pickup-native";
import type { ProbeReport, ProbeRequest } from "./probe";

export interface CodexEntryDeps {
  connectPickup?: typeof connectPickup;
  env: Env;
  assets: CandidateAssets;
  runner: Runner;
  observe(request: ProbeRequest): Promise<ProbeReport>;
  now(): string;
}

export function codexIdentity(revision: string, deps: CodexEntryDeps): Result<SessionRef> {
  if (revision !== deps.assets.revision) return { ok: false, reason: "candidate revision differs from the expected asset content; stop and identify the executed candidate" };
  const own = resolveIdentity({ env: deps.env, sources: [SOURCE] });
  if (!own.ok) return own;
  if (own.value.source.runtime !== "codex") return { ok: false, reason: "native entry requires initiating Codex identity" };
  if (deps.env.CODEX_HOME) return { ok: false, reason: "alternate-home native entry is unsupported" };
  return own;
}

export function taxonomy(cwd: string, root: string) {
  return [
    "## Taxonomy", readTextIfExists(join(root, "skills/spec/taxonomy.md")) ?? "",
    readTextIfExists(join(cwd, ".claude/taxonomy.md")) ?? "No project taxonomy found — use free-form area/domain values.",
  ].join("\n");
}
