# Mode: rank

Build a pool of every viable option for one decision, then have 6 personas rank **all** of them. Use it when the
question is "which of many ways is best" (pricing models, plan structures, positioning lines, offers), not "is this one
design right".

## 1. Build the pool

- Research first, never from memory: launch 2 `deep-research-analyst` agents in one message (the market's real options with sources; the theory and evidence behind them). Ask each for a numbered pool with one line, the evidence and the risk per option.
- Turn the research into **10-15 complete options**, each concrete enough to picture (real numbers, names, rules). Include the current state as a control and a few deliberately extreme ones so the ranking has range.
- Write `brief.md` in the work folder: who we are, today's problem, real customers and numbers, the market, the options, plus a short list of layerable tactics to vote yes/no on. Every later round reads this file instead of a pasted prompt.

## 2. Pick 6 personas that disagree

Mix buyers with different stakes (small, large, emotional, analytical) and professionals with different lenses
(strategy, money, selling). In a project with a persona library, pick from its index (CRM: `docs/business/personas/README.md`);
**read only the index**, never the persona files.

## 3. Launch

All 6 in one message, `run_in_background: true`, `model` as the user asked (default: omit). Each prompt: "Read
`<persona file>` and become that person. Read `<brief.md>`. Edit nothing." Then require exactly:

```
RANKING (1 = best): every option, one sentence why each
TACTICS: yes/no per tactic, a few words why
FIRST QUOTE / LAST QUOTE: gut line on #1 and on the last
<one persona-specific line: what would make me sign / my fix to #1 / the biggest risk in #1>
```

## 4. Aggregate

Average rank per option across the 6 (lower is better); mark each persona's top 3 and bottom 3. Count tactic votes.
Show the scoreboard sorted by average, then the clear signals (what loses with everyone, where buyers and
professionals split), then your recommendation.
