import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSource } from "../identity";
import type { CodexSource, SourceRef } from "../sessions";
import { inspectCandidate, type CandidateAssets } from "./candidate";
import { ALIASES } from "./invocation";

export interface CodexInstallationReader {
  source: CodexSource;
  request(method: "plugin/installed" | "skills/list", params: { cwds: [string]; forceReload?: true },
    signal: AbortSignal): Promise<Result<unknown>>;
}

interface InstallationRequest {
  source: SourceRef;
  cwd: string;
  revision: string;
  skillPath?: string;
}

export type CodexInstallation = CandidateAssets & { id: string; enabled: true };
const UNKNOWN = { ok: false, reason: "cannot verify the installed Codex plugin and active skills for this checkout" } as const;
const CHANGED = { ok: false, reason: "installed Codex package differs from the pinned candidate" } as const;
const CANONICAL = "skills/spec/SKILL.md";
const ENTRY = "spec-driven:spec";

function installedPlugin(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.marketplaces)
    || !Array.isArray(value.marketplaceLoadErrors) || value.marketplaceLoadErrors.length) return;
  let found: { id: string; version: string } | undefined;
  for (const market of value.marketplaces) {
    if (!isRecord(market) || typeof market.name !== "string" || !Array.isArray(market.plugins)) return;
    for (const plugin of market.plugins) {
      if (!isRecord(plugin) || typeof plugin.id !== "string" || typeof plugin.name !== "string") return;
      if (plugin.name !== "spec-driven" && !plugin.id.startsWith("spec-driven@")) continue;
      if (found || plugin.name !== "spec-driven" || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(market.name)
        || plugin.id !== `spec-driven@${market.name}` || plugin.installed !== true || plugin.enabled !== true
        || plugin.availability !== "AVAILABLE" || plugin.disabledReason !== null
        || typeof plugin.localVersion !== "string" || !plugin.localVersion) return;
      found = { id: plugin.id, version: plugin.localVersion };
    }
  }
  return found;
}

type CatalogRequest = Omit<InstallationRequest, "revision">;

function skillRoot(value: unknown, id: string, { cwd, skillPath }: CatalogRequest) {
  if (!isRecord(value) || !Array.isArray(value.data) || value.data.length !== 1) return;
  const [row] = value.data;
  if (!isRecord(row) || row.cwd !== cwd || !Array.isArray(row.skills) || !Array.isArray(row.errors) || row.errors.length) return;
  const skills = new Map<string, { path: string; enabled: boolean }>();
  const paths = new Set<string>();
  const otherPaths = new Set<string>();
  const systemNames = new Set<string>();
  for (const skill of row.skills) {
    if (!isRecord(skill) || typeof skill.name !== "string" || typeof skill.path !== "string"
      || typeof skill.enabled !== "boolean" || !(skill.pluginId === null || typeof skill.pluginId === "string")) return;
    if (skill.pluginId !== id) {
      if (skill.pluginId?.startsWith("spec-driven@")) return;
      if (skill.name.startsWith("spec-driven:")) {
        if (skill.pluginId !== null || skill.scope !== "system") return;
        systemNames.add(skill.name);
      }
      otherPaths.add(skill.path);
      continue;
    }
    if (skills.has(skill.name) || paths.has(skill.path)) return;
    skills.set(skill.name, { path: skill.path, enabled: skill.enabled });
    paths.add(skill.path);
  }
  if ([...systemNames].some((name) => skills.has(name))) return;
  const canonical = skills.get(ENTRY);
  if (!canonical?.enabled || !canonical.path.endsWith("/" + CANONICAL)) return;
  const root = canonical.path.slice(0, -CANONICAL.length - 1);
  if (!isAbsolute(root) || realpathSync(root) !== root) return;
  for (const path of paths) {
    if (otherPaths.has(path) || !path.startsWith(join(root, "skills") + "/") || realpathSync(path) !== path) return;
  }
  if (skillPath === undefined || skillPath === canonical.path) return root;
  for (const [file, mode] of ALIASES) {
    const alias = skills.get(`${ENTRY}-${mode}`);
    if (alias?.enabled && alias.path === skillPath && skillPath === join(root, file)) return root;
  }
}

async function observe(input: CatalogRequest, reader: CodexInstallationReader, signal: AbortSignal): Promise<Result<CodexInstallation>> {
  const { cwd } = input;
  const bound = () => !signal.aborted && sameSource(reader.source, LOCAL_CODEX);
  if (!bound() || !sameSource(input.source, LOCAL_CODEX)
    || !isAbsolute(cwd) || realpathSync(cwd) !== cwd || !statSync(cwd).isDirectory()) return UNKNOWN;
  const catalog = await reader.request("plugin/installed", { cwds: [cwd] }, signal);
  if (!catalog.ok || !bound()) return UNKNOWN;
  const plugin = installedPlugin(catalog.value);
  if (!plugin) return UNKNOWN;
  const skills = await reader.request("skills/list", { cwds: [cwd], forceReload: true }, signal);
  if (!skills.ok || !bound()) return UNKNOWN;
  const root = skillRoot(skills.value, plugin.id, input);
  if (!root) return UNKNOWN;
  const assets = inspectCandidate(root);
  if (!assets.ok || assets.value.root !== root || assets.value.version !== plugin.version || !bound()) return CHANGED;
  return { ok: true, value: { ...assets.value, id: plugin.id, enabled: true } };
}

export async function inspectCodexCatalog(input: CatalogRequest, reader: CodexInstallationReader,
  cancel?: AbortSignal): Promise<Result<CodexInstallation>> {
  const deadline = AbortSignal.timeout(5_000);
  const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
  const expired = Promise.withResolvers<typeof UNKNOWN>();
  const abort = () => expired.resolve(UNKNOWN);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([observe({ ...input }, reader, signal), expired.promise]);
  } catch {
    return UNKNOWN;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function readCodexInstallation(input: InstallationRequest, reader: CodexInstallationReader,
  cancel?: AbortSignal): Promise<Result<CodexInstallation>> {
  const { revision } = input;
  if (!/^sha256:[0-9a-f]{64}$/.test(revision)) return UNKNOWN;
  const found = await inspectCodexCatalog(input, reader, cancel);
  return found.ok && found.value.revision !== revision ? CHANGED : found;
}
