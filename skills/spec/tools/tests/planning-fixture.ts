import { join } from "node:path";
import { parseInvocation } from "../runtime/codex/invocation";
import type { CodexEntryRequest } from "../runtime/codex/entry";

interface Writer { write(path: string, text: string): void }

export const slug = "cart-totals";
export const dir = "docs/specs/" + slug;
export const brief = "# Product brief\nShoppers keep both discounts.\n";

export function stub(pilot: Writer) {
  pilot.write(`${dir}/CLAUDE.md`, "---\nstatus: prep\ncreated: a\nupdated: b\npriority: p1\narea: [shop]\n---\n# Cart totals\n");
  pilot.write(`${dir}/product-brief.md`, brief);
}

export function research(pilot: Writer) {
  pilot.write(`${dir}/research/2026-12-11-wave-1-cart.md`, "---\nlens: implementation\nwave: 1\n---\n# Cart\nsrc/cart.ts:1\n");
  pilot.write(`${dir}/research/2026-12-11-craft-cart.md`, "---\nlens: craft\n---\n# Reuse fixtures\n");
}

export function plan(pilot: Writer) {
  pilot.write(`${dir}/CLAUDE.md`, "---\nstatus: draft\ncreated: a\nupdated: b\npriority: p1\narea: [shop]\n---\n# Cart totals\n");
  pilot.write(`${dir}/ledger/INDEX.md`, "# Ledger Index (layout v1)\n");
  pilot.write(`${dir}/progress.md`, "- [ ] Phase 1 — Discounts → `phases/phase-1-price.md`\n- [ ] Phase 2 — Announce → `phases/phase-2-post.md`\n");
  pilot.write(`${dir}/phases/phase-1-price.md`, "---\nneeds: []\npr: A\n---\n## Deliverables\n- [ ] Compute both discounts\n");
  pilot.write(`${dir}/phases/phase-2-post.md`, "---\nneeds: [1]\ncode: false\ngate: outward\n---\n## Deliverables\n- [ ] Gate: owner approval\n- [ ] Send release note\n");
}

export const own = "native-own";
export const quote = "Keep my  two discounts, please!";

export function planningRequest(mode: string, root: string, cwd: string, original: string): CodexEntryRequest {
  const args = ["--skill", join(root, "skills", "spec-" + mode, "SKILL.md"), "--legacy-project", original, "--revision", "expected"];
  if (mode === "idea") args.push("--request", quote, "--idea-slug", slug);
  else args.push("--request", slug);
  if (mode === "create") args.push("--from-prep", own);
  return { cwd, ...parseInvocation(args, root, () => false) };
}
