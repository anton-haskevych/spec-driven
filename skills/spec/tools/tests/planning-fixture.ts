interface Writer { write(path: string, text: string): void }

export const slug = "cart-totals";
export const dir = "docs/specs/" + slug;
const brief = "# Product brief\nShoppers keep both discounts.\n";

export function stub(pilot: Writer) {
  pilot.write(`${dir}/CLAUDE.md`, "---\nstatus: prep\ncreated: a\nupdated: b\npriority: p1\narea: [shop]\n---\n# Cart totals\n");
  pilot.write(`${dir}/product-brief.md`, brief);
}

export function research(pilot: Writer) {
  pilot.write(`${dir}/research/2026-12-11-wave-1-cart.md`, "---\nlens: implementation\nwave: 1\n---\n# Cart\nsrc/cart.ts:1\n");
  pilot.write(`${dir}/research/2026-12-11-craft-cart.md`, "---\nlens: craft\n---\n# Reuse fixtures\n");
}

