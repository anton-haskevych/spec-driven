---
date: 2026-12-30
phase: 5
slug: look-at-a-cloud-machine
---

# What a Claude Cloud machine can reach

*Source of record, do not edit. One cloud session, started by hand on 2026-12-30 at 04:20 PST with Claude Code 2.1.358, on main at the time. It pushed three empty commits to `cloud/setup-and-check-workers-look-5` (`5ccb049f6`, `5187ccfe1`, `69fe6f419`) 50 seconds later. Its transcript was read as well.*

| Question | Answer |
|---|---|
| Public websites | **No**, with the network settings this session had |
| `gh` | **Partly.** What uses REST works, what uses GraphQL doesn't |
| Browser | **Yes**, for pages the machine serves itself |
| Commit text and `Spec-Evidence` note | **Yes**, they arrive as written |

## Websites

- `example.com`, `en.wikipedia.org`, `news.ycombinator.com` and `bun.sh`: curl exit 56, `CONNECT tunnel failed, response 403`. The machine's proxy names the reason: "this session's network settings don't allow this host". The sites were never reached.
- `registry.npmjs.org`: 200.
- `https://github.com` as a web page: 400 from the proxy. `git fetch` and `git push` work.
- The session has no WebFetch of its own. A helper agent has one, and it failed on `example.com` too (`ENOTFOUND`).

The refusal is a setting of the cloud environment, not of the site. Not tried: an environment that allows the host.

## gh

`gh` 2.89.0 is installed.

- Works: `gh api repos/{owner}/{repo}`, `gh run list`.
- Refused: `gh pr list`, `gh pr view` ("HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API").
- `gh auth status` exits 1 and calls the token invalid, although `gh api` works. It says nothing about whether `gh` can be used.

## Browser

Playwright and its Chromium 159 are installed, and so is `google-chrome`. No Firefox. A page from `python3 -m http.server` on localhost opened with 200, with its title, heading and a screenshot. `https://example.com` failed with `net::ERR_TUNNEL_CONNECTION_FAILED`, and its screenshot is an empty white page that still saves without an error.

## Commits

Each commit had a subject, two paragraphs (705 to 908 characters, each paragraph one long line), then `Spec-Evidence: <id>` and `Co-Authored-By`. On origin the messages say what the session typed. Git reads both notes from all three. No line was added or wrapped.

`readReport` gives today's answer, `nobody reads Spec-Evidence`, which phase 6 changes.

## What follows

- **Phase 6:** nothing changes. The form in `technical.md` holds. The three commits are real examples for its reader.
- **Phase 7:** the short text says which of these work. A check that needs a website says `cloud: false`, unless the project's cloud environment allows that host.
