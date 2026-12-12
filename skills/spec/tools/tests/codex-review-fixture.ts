interface ReviewFixture {
  agents: string[];
  slug: string;
  forks: string;
}

export function paymentReview(problem?: string): string {
  const slug = "payment-boundary";
  if (problem === "empty") return "  ";
  if (problem === "unanswered") return reviewFixture({ slug, forks: "- pending | Round or truncate? | No user answer" });
  if (problem === "invisible") return reviewFixture({ slug, forks: "- answered | Round or truncate? | <!-- answer pending -->" });
  if (problem === "override") return reviewFixture({ slug }).replace(".claude/agents/", "agents/");
  if (problem === "false-credit") return reviewFixture({ slug, agents: ["principal-engineer", "integration-architect"] });
  return reviewFixture({ slug });
}

export function reviewFixture(options: Partial<ReviewFixture> = {}): string {
  const { agents = ["principal-engineer"], slug = "checkout", forks = "- none" } = options;
  return `---
date: 2026-12-11
spec-phase-at-review: 1 Total
agents: [${agents.join(", ")}]
slug: ${slug}
---
# Review — ${slug}

## Summary

Partial coverage. The council found no issue with the total.

- Specialist | principal-engineer | a | sound | agents/principal-engineer.md
- Specialist | integration-architect | b | failed | .claude/agents/integration-architect.md
- Specialist | adversarial-tester | c | empty | agents/adversarial-tester.md
- Specialist | code-quality-reviewer | d | timeout | agents/code-quality-reviewer.md
- Specialist | prior-art-reviewer | - | missing | agents/prior-art-reviewer.md

## Forks put to the user

${forks}

## Resolved by the synthesizer

None.

## Findings

No findings from the responding seats.

## Rejected or unverified

None.
`;
}
