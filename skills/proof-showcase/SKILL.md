---
name: proof-showcase
description: "Prove a change people see in a browser by running it in the real app yourself, screenshotting every step, checking what the server actually received, and publishing one page: verdict tiles, one section per scenario with caption + screenshot rows, the requests sent, and what was not covered. Needs a browser tool and says so when there is none. Use when asked to QA, demo or showcase a UI change or a PR, \"show me it works\", \"did you test it yourself\", \"capture screenshots\", \"proof\", or before handing a held PR to review. Not for running a project's tests or checks."
argument-hint: "<PR number, branch or feature to prove>"
---

# Proof showcase — run it, capture it, show it

The deliverable is evidence a reviewer trusts at a glance: real clicks in the real app, a screenshot per step,
the server's own record of what arrived, and an honest list of what was not proven. Never "verified from the code".

## What this needs

Look for both before you plan, and say in your first message which one is missing.

- **A browser you can drive and screenshot.** Any will do: chrome-devtools MCP, another browser tool, or the project's own
  Playwright from the shell. Use one with its own login, never the user's own browser unless they ask for it.
  **None:** say "I have no browser here, so nothing on screen is proven". Then show what the server and the tests can
  prove, and give every claim about the screen the verdict **Not proven**. Same when the app won't start or you can't log in.
- **A way to publish a page,** such as Claude's Artifact tool. **None:** the final reply carries everything itself: the
  verdicts, the version tested, the decisive requests and what was not covered. Attach the screenshots if you can. If
  the machine goes away after the session, say that they go with it.

## 0. Say what is already proven

Before touching the browser, answer in one or two lines: which automated tests cover this (e2e? unit only?) and
whether anyone ran it in the real app since the last code change (a merge counts as a change). That answer opens
the final report too.

## 1. Plan the scenarios (no question to the user)

From the PR's outcome / spec / diff, pick 3 to 5 scenarios a user would actually hit, not one per code branch:
- the **happy path** for each choice the change offers;
- **the way out** (Back, Cancel, Close) and that it changes nothing;
- **abuse**: double click, a second tab changing the same data while a dialog is open, a stale page;
- **persisted result**: reopen the record afterwards and confirm the effect stuck (balances, counts, status);
- **what today's merge or refactor touched**, if any: that path gets its own scenario.

Name for each the "right" result you expect *before* running it.

## 2. Boot and log in

- Use the project's own runner (its run or dev-stack skill, `CLAUDE.md` or `AGENTS.md`). Read the resolved ports; never assume.
- Log in through the login page yourself, with a local or test account. Made-up data only, never real customers.
- Switch on whatever the flow needs to show its full UI (feature toggles, automated messages, settings) and say so
  in the page. Never send real emails, texts or charges: pick the "don't send" answer and record that you did.

## 3. Set up data through the UI

Create the state the scenario needs the way a user would (place the order, book the seat, add the member).
API seeding only for data unrelated to the flow under test. Setup screenshots are optional; keep one that shows
the starting state ("3 of 10 seats left").

## 4. Run each scenario and capture

- Screenshot **while the result is on screen**: the dialog, the toast, the reopened record. Toasts vanish; take
  them right after the action. One screenshot per step that proves something.
- Save into a gitignored folder inside the workspace (some browser tools only write there), as
  `<folder>/qa-<pr or branch>/shots/NN-short-slug.png`. Check with `git check-ignore`.
- Numbered names in run order (`01-…`, `02-…`) become the page's order.
- **Cross-check the server**: search the backend request log (or the network panel) for the calls the UI made and keep
  the bodies that prove it: the choice sent, a single request after a double click, nothing sent after Back.
- Anything surprising: confirm from the log whether it is a bug, expected for this stage (cite the spec/phase),
  or out of scope.
- Give every claim one verdict: **Pass**, **Expected** (with why), **Finding** or **Not proven** (with what was missing).
  A claim about the screen passes only with a screenshot from this run. A good response from the server doesn't prove the screen.

## 5. Publish the page

Copy `references/page-template.html` (beside this file) to `index.html` next to `shots/`, fill it, look at it once
rendered, then publish it together with the screenshots by your page tool's own rules. The shape that worked:

1. **Header**: eyebrow `QA run · PR #<n> · <spec/group>`, the change in user words as the H1, one line on how it
   was run (local stack, branch head sha, role, date), one meta line naming the test data.
2. **Verdict tiles**: one per claim, chip Pass / Expected / Finding / Not proven, a bold claim, one line of proof.
3. **One section per scenario**: two-line intro, then rows of `NN · title · one-sentence caption (+ chip)` beside
   the screenshot. Captions state what is seen, quoting toast text exactly.
4. **What the app sent**: the decisive request bodies from the server log, trimmed.
5. **Not covered, and findings**: what has no e2e test, what could not be driven and why, what was skipped on
   purpose (real emails), and findings outside the change with where they belong.

**Before publishing, look through every screenshot and request.** Remove passwords, tokens, cookies and real people's
details, or leave that one out and say so.

Plain words, no em dashes, no internal jargon in captions.

## 6. Clean up and report

Stop every server, watcher and browser tab this session started. Then a short reply: the tested/not-tested answer
from step 0, the link (or the evidence itself, see *What this needs*), one line per claim with its verdict, what was
not covered, and "nothing is running". Don't commit the screenshots.
