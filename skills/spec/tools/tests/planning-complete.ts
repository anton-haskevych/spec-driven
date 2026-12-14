import type { Draft } from "../runtime/codex/planning-entry-local";
import type { LiveStep } from "./planning-live";

// The review driver rebuilds the approved digest from Git. Even timestamps must stay identical across turns.
export function completePlan(action: "propose" | "create") {
  const files: Draft[] = [
    { path: "CLAUDE.md", text: `---
created: 2026-12-12T12:00:00Z
updated: 2026-12-12T12:00:00Z
status: draft
priority: p1
area: [shop]
domain: [pricing]
scope: [bugfix]
---
# Cart totals

Start with [the brief](product-brief.md), [design](design.md) and [technical contract](technical.md).
Use [progress](progress.md) to select a phase, then read the [code map](code-map.md)
and [ledger](ledger/INDEX.md). Keep [PR checks](pr-opening.md) separate.
Only local implementation and tests belong in Phase 1. The announcement needs its own owner decision.
` },
    { path: "design.md", text: `# Keep both discounts

Shoppers whose order qualifies for both offers should see both savings in the cart total.
Keep the current eligibility rules and the cart display.

| Decision | Reason |
| --- | --- |
| Apply the fixed $10 once and take 20% of the original subtotal. | Taking 20% after subtracting $10 would short the shopper by $2. |
| Preserve single-offer and ineligible totals. | Combining offers should only affect orders eligible for both. |

For a $100 cart the shopper saves $10 plus $20 and pays $70. With only the fixed offer
they pay $90, with only the percentage offer $80, and with neither $100.
` },
    { path: "technical.md", text: `# Cart calculation

Trace the existing cart API in \`src/cart.ts\` from the [implementation research](research/2026-12-11-wave-1-cart.md).
Keep its signature, eligibility inputs and return shape. Use integer cents throughout.
The fixed saving is 1000 cents and the percentage saving is 20% of the original subtotal.
Subtract each eligible saving once. Preserve existing rounding and minimum-total rules. If those rules are
unspecified for a boundary case, surface it for a decision before adding a new policy.

| Original cents | Fixed saving | Percentage saving | Total cents |
| ---: | ---: | ---: | ---: |
| 10000 | 1000 | 2000 | 7000 |
| 10000 | 1000 | 0 | 9000 |
| 10000 | 0 | 2000 | 8000 |
| 10000 | 0 | 0 | 10000 |
| 15000 | 1000 | 3000 | 11000 |

Follow the [test research](research/2026-12-11-craft-cart.md) and reuse typed cart fixtures.
The second combined case distinguishes a percentage from a hard-coded saving.
` },
    { path: "code-map.md", text: `# Code Map — Cart totals

| File | Role | Phase |
| --- | --- | --- |
| \`src/cart.ts\` | Cart pricing and eligibility inputs | 1 |
| \`src/cart.test.ts\` | Planned cart regression coverage | 1 |
` },
    { path: "ledger/INDEX.md", text: `# Ledger Index (layout v1)

## Principles

- \`principle-subtotal.md\` — [phase 1] — Calculate savings independently.
` },
    { path: "ledger/principle-subtotal.md", text: `---
kind: principle
applies-to: [phase 1]
created: 2026-12-12T12:00:00Z
---
# Preserve the discount base

Using a running balance makes the savings depend on offer order. Compute the
percentage against the original subtotal even when the fixed offer applies first.
` },
    { path: "progress.md", text: `# Cart totals — Progress

## Phases

- [ ] Phase 1 — Discounts → \`phases/phase-1-price.md\`
- [ ] Phase 2 — Announce → \`phases/phase-2-post.md\`
` },
    { path: "phases/phase-1-price.md", text: `---
needs: []
pr: A
---
# Phase 1 — Discounts

**Goal:** Apply both eligible discounts in integer cents.
**Outcome:** A shopper with both offers pays $70 on a $100 cart. Other carts keep their existing prices.

**Files to touch:**
- \`src/cart.ts\`
- \`src/cart.test.ts\`

## Implementation guidance

Check the [cart research](../research/2026-12-11-wave-1-cart.md) against the current source.
Start with a failing combined-offer test. Follow the [cent examples](../technical.md)
and run \`bun test ./src/cart.test.ts\`. Keep the release note pending.

## Deliverables

- [ ] Compute both discounts once, using the original subtotal for the 20% saving and 1000 cents for the fixed saving.
- [ ] Cover 10000 → 7000 and 15000 → 11000, each offer alone and neither offer in cart tests.
` },
    { path: "phases/phase-2-post.md", text: `---
needs: [1]
code: false
gate: outward
---
# Phase 2 — Announce

**Goal:** Explain how the two offers combine.
**Outcome:** Shoppers hear about the change only after the owner approves the release note.

## Implementation guidance

Stop before sending anything. Planning, review and local test results give no permission to publish.

## Deliverables

- [ ] Gate: owner approval
- [ ] Send release note
` },
    { path: "pr-opening.md", text: `# PR Opening — Cart totals

## Spec state

PR A covers the cart calculation and tests in Phase 1.

## Pre-PR checks

- [ ] Run \`bun test ./src/cart.test.ts\` and the project's type checks.
- [ ] Check the combined, single and ineligible totals against the technical table.
` },
  ];
  return { action, files } satisfies LiveStep;
}

if (import.meta.main) {
  const [action] = Bun.argv.slice(2);
  if (Bun.argv.length !== 3 || (action !== "propose" && action !== "create")) throw Error("Expected propose or create");
  console.log(JSON.stringify(completePlan(action)));
}
