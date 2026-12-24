---
kind: gotcha
applies-to: [general]
created: 2026-12-23T19:22:22-08:00
---

# A test without `places` says nothing about taking a phase

`claimCommand` runs without `places` in several tests. Then only the claim counts, and "take it over" looked fine while every real session was refused: a session that runs has a row, and `enter` refused for the row. Use `crewInHub` for the rows, or pass `placesInHub` as `release-hold.git.test.ts` does.
