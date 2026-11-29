# Mode: design

Each professional proposes **their own complete design** from one shared brief, then you blend. Use it when there is
no option list yet and you want different experts to build the answer (a plan ladder, an offer, a page structure).

## 1. The brief

Write `brief-<topic>.md` in the work folder:
- **Facts the user corrected.** Every correction the user made earlier in the session goes here, word for word, at the top ("sales-led: every studio starts through a founder call", "the subscription is the main revenue"). Reviewers who miss them waste the round.
- Real customers and numbers (live data where you can read it), costs that grow with use, the feature inventory, the market, the user's preferences (round numbers, no gimmicks).
- What was already rejected and why.

## 2. Pick 5-6 professionals with different lenses

For example: a buyer from the target market, a packaging strategist, a sales closer, a domain coach, a unit-economics
CFO. In a project with a persona library, pick from its index (CRM: `docs/business/personas/README.md`); read only the index.

## 3. Launch

All in one message, `run_in_background: true`, `model` as the user asked (default: omit). Each prompt: "Read
`<persona file>` and `<brief>`. Edit nothing. Design what you would ship." Require the same shape from everyone so the
designs line up:

```
PROPOSAL NAME
TIERS: name, price, who it's for, what's included, the rule that decides the tier
USAGE & ADD-ONS
OFFERINGS
SAY IT FACE TO FACE: the one or two sentences said on a call
TODAY'S CUSTOMERS UNDER THIS: what each real customer pays
DON'T: three things to avoid
```

## 4. Blend

A table of all designs side by side (one row per designer, one column per tier or decision), then: where all agree
(adopt), where they split (pick one, one-line reason), and the blend as one concrete proposal with what each current
customer would pay.
