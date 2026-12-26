import { isRecord } from "./frontmatter";

export type WaitReasons = Record<string, string>;

export function readReasons(value: unknown): WaitReasons | undefined {
  if (!isRecord(value)) return;
  const pairs = Object.entries(value).flatMap(([key, line]) => {
    const ref = key.replace(/^phase\s+/i, "").trim();
    return ref && typeof line === "string" && line.trim() && !/[\r\n]/.test(line) ? [[ref, line.trim()]] : [];
  });
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}
