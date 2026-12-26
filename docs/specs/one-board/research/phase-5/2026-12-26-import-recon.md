# Import path at 7699b128

The caller in dispatch.ts:136 starts upkeep after a change. plan/upkeep-main.ts:12-30 checks the lease,
writer and project. plan/board-upkeep.ts:43-74 plans against published settings and a record snapshot,
then retries banners. plan/upkeep-batch.ts:13-44 includes joins and missing coverage, with no files yet.
commands/card/import.ts:16-21 reads the checkout. cards/backlog-card.ts:14-51 maps it to the quote and
recognizes an origin even after closing. portfolio/cards.ts:25 filters files in both list surfaces.

First red case in tests/backlog-card.test.ts exercises parseBacklogItem and the real import plan with an
unquoted colon and a long number. backlog/items.ts:44 discards invalid YAML. cards/contact.ts:13 rejects
a raw run. The next cases exercise the same data through upkeep and an isolated Git origin.
