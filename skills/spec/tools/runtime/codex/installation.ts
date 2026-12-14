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

function installedPlugins(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.marketplaces)
    || !Array.isArray(value.marketplaceLoadErrors) || value.marketplaceLoadErrors.length) return;
  const found = new Map<string, string>();
  for (const market of value.marketplaces) {
    if (!isRecord(market) || typeof market.name !== "string" || !Array.isArray(market.plugins)) return;
    for (const plugin of market.plugins) {
      if (!isRecord(plugin) || typeof plugin.id !== "string" || typeof plugin.name !== "string") return;
      if (plugin.name !== "spec-driven" && !plugin.id.startsWith("spec-driven@")) continue;
      if (found.has(plugin.id) || plugin.name !== "spec-driven" || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(market.name)
        || plugin.id !== `spec-driven@${market.name}` || plugin.installed !== true || plugin.enabled !== true
        || plugin.availability !== "AVAILABLE" || plugin.disabledReason !== null
        || typeof plugin.localVersion !== "string" || !plugin.localVersion) return;
      found.set(plugin.id, plugin.localVersion);
    }
  }
  if (found.size) return found;
}

type CatalogRequest = Omit<InstallationRequest, "revision">;

function skillRoot(value: unknown, id: string, { cwd, skillPath }: CatalogRequest, owners: ReadonlyMap<string, string>) {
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
      if (skill.pluginId?.startsWith("spec-driven@")) {
        if (!owners.has(skill.pluginId) || !isAbsolute(skill.path) || realpathSync(skill.path) !== skill.path) return;
      } else if (skill.name.startsWith("spec-driven:")) {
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

async function observe(input: CatalogRequest | InstallationRequest, reader: CodexInstallationReader, signal: AbortSignal): Promise<Result<CodexInstallation>> {
  const { cwd } = input;
  const bound = () => !signal.aborted && sameSource(reader.source, LOCAL_CODEX);
  if (!bound() || !sameSource(input.source, LOCAL_CODEX)
    || !isAbsolute(cwd) || realpathSync(cwd) !== cwd || !statSync(cwd).isDirectory()) return UNKNOWN;
  const catalog = await reader.request("plugin/installed", { cwds: [cwd] }, signal);
  if (!catalog.ok || !bound()) return UNKNOWN;
  const owners = installedPlugins(catalog.value);
  if (!owners || (owners.size > 1 && (!input.skillPath || !("revision" in input)))) return UNKNOWN;
  const skills = await reader.request("skills/list", { cwds: [cwd], forceReload: true }, signal);
  if (!skills.ok || !bound()) return UNKNOWN;
  const matches = [...owners].flatMap(([id, version]) => {
    const root = skillRoot(skills.value, id, input, owners);
    return root ? [{ root, id, version }] : [];
  });
  const [plugin] = matches;
  if (!plugin || matches.length !== 1) return UNKNOWN;
  const { root } = plugin;
  const assets = inspectCandidate(root);
  if (!assets.ok || assets.value.root !== root || assets.value.version !== plugin.version || !bound()) return CHANGED;
  return { ok: true, value: { ...assets.value, id: plugin.id, enabled: true } };
}

async function catalogRead(input: CatalogRequest | InstallationRequest, reader: CodexInstallationReader,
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

export function inspectCodexCatalog({ source, cwd, skillPath }: CatalogRequest, reader: CodexInstallationReader,
  cancel?: AbortSignal) {
  return catalogRead({ source, cwd, skillPath }, reader, cancel);
}

export async function readCodexInstallation(input: InstallationRequest, reader: CodexInstallationReader,
  cancel?: AbortSignal): Promise<Result<CodexInstallation>> {
  const { revision } = input;
  if (!/^sha256:[0-9a-f]{64}$/.test(revision)) return UNKNOWN;
  const found = await catalogRead(input, reader, cancel);
  return found.ok && found.value.revision !== revision ? CHANGED : found;
}
