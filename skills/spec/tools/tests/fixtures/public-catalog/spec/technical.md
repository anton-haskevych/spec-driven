# Comparing the readers

## Burst sample

`measurements/burst-sample.json`, 2026-11-18, isolated clients, one run on the test database with one branch: 60 requests, 8 throttled, no handler errors. The provider changed the connection limit on December 1. The sample shows that throttling happened. It doesn't show how often it happens now.

## Costs

- Three credits a month cover extra edge caching, if there is any. They don't limit hosting.
- Hosting a persistent reader has no estimate yet. The comparison makes one.

## Runs

Both readers, each with today's traffic (three lookups per visit) and with simulated merged traffic (one lookup). Same inputs and the same check for right hours. Holding connections open and answering identical requests once are two effects, so measure them apart.
