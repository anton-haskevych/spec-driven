import { lstatSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import type { Result } from "../core/result";
import { clearLease, EXCLUSIVE, LEGACY } from "./abandoned-lock";
import { contention, enclosingWriter } from "./admission";
import { activeEdit, EditInProgress } from "./edit-marker";

export const changed = { ok: false, reason: "workspace lease changed; reconcile the pending operation before retrying" } as const;
export const held = contention("workspace lease held; check the pending operation");
export interface LeaseOverlap {
  scope: string;
  permits(other: string): boolean;
}

export type LeaseMode = "exclusive" | "legacy" | "crew";

// Each side publishes before looking for the other. Once admitted, it stays protected by its own
// file while later contenders back out. A lock whose process is proven gone is cleared on the way.
function conflicts(file: string, overlap?: LeaseOverlap): boolean {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!overlap || !stat.isFile()) return true;
  const token = readIfPresent(file);
  if (token === undefined) return false;
  const nonce = token.slice(0, 36);
  const name = basename(file);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(nonce)
    || token[36] !== "|") return true;
  if (name !== EXCLUSIVE && /^workspace\.legacy-[1-9][0-9]*-(.+)$/.exec(name)?.[1] !== nonce) return true;
  return !overlap.permits(token.slice(37));
}

const heldBecause = (reason: string) => contention("workspace lease held · " + reason);

export function admit(dir: string, mode: LeaseMode, overlap?: LeaseOverlap, settle = clearLease): Result<true> {
  try {
    if (mode !== "legacy") {
      const own = mode === "crew" ? enclosingWriter.getStore() : undefined;
      if (own && !own.verify().ok) return changed;
      let waiting: EditInProgress | ReturnType<typeof contention> | undefined;
      for (const pending of readdirSync(dir)) {
        const file = join(dir, pending);
        if (!pending.startsWith(LEGACY) || file === own?.file || !conflicts(file, overlap)) continue;
        const state = settle(dir, pending);
        if (state.kind === "abandoned") continue;
        const reason = "another command holds spec-board/" + pending + " · " + state.reason;
        const nonce = /^workspace\.legacy-[1-9]\d*-([a-f0-9-]{36})$/.exec(pending)?.[1];
        const token = nonce && readIfPresent(file);
        if (mode === "crew" && overlap && token?.startsWith(nonce + "|edit:")) {
          const edit = activeEdit(dir, pending, token);
          if (edit) {
            waiting = edit;
            continue;
          }
        }
        if ((nonce && (token === nonce || token === undefined || (!overlap && token.startsWith(nonce + "|"))))
          || /\.(lock|tmp-[a-f0-9-]{36})$/.test(pending)) waiting ??= contention(reason);
        else return { ok: false, reason };
      }
      if (waiting) return waiting;
    } else if (conflicts(join(dir, EXCLUSIVE), overlap)) {
      const token = readIfPresent(join(dir, EXCLUSIVE));
      if (token === undefined) return held;
      if (!ordinaryMarker(join(dir, EXCLUSIVE))) return { ok: false, reason: "workspace lease held by interrupted or unknown publication" };
      const state = settle(dir, EXCLUSIVE);
      if (state.kind === "held") {
        const refusal = heldBecause(state.reason);
        return !overlap || overlap.scope.startsWith("prepare:") || !token.includes("|") && overlap.scope.startsWith("edit:")
          ? refusal : { ok: false, reason: refusal.reason };
      }
    }
    return { ok: true, value: true };
  } catch { return changed; }
}

export function ordinaryMarker(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return true;
  if (!stat.isFile()) return false;
  const value = readIfPresent(file);
  return value === undefined || /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}(?:\||$)/.test(value);
}

export function acquire(dir: string, file: string, token: string, nonce: string) {
  if (createExclusive(file, token, nonce)) return;
  if (!ordinaryMarker(file)) return { ok: false, reason: "workspace lease held by interrupted or unknown publication" } as const;
  const state = clearLease(dir, basename(file));
  return state.kind === "held" ? heldBecause(state.reason) : createExclusive(file, token, nonce) ? undefined : held;
}
