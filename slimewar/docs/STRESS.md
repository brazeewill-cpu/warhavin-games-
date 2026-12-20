# Synchronous command-burst acceptance

`node tests/stress.test.mjs` exercises the real simulation and compact transport
without a renderer or artificial command throttling. It covers:

- 1,000 funded build/recycle pairs, repeated placement/sale callbacks, exact
  spending, unique identifiers and the existing 300-event presentation budget.
- 1,000 craft/deploy/upgrade calls per operation, resource exhaustion, the
  100-charge limit and rejection of duplicate location use.
- 1,000 terrain confirmation replays, compact recovery halfway through retries,
  stale signatures and exact one-time charging.
- Terrain confirmation at a saturated effect buffer, including read-only
  replacement and allocation faults. Earlier event identities, terrain and
  resources remain intact on failure.
- 1,000 edits of 256 tiles each. Transient terrain notifications contain only
  tower ID, first affected coordinate and tile count; the full latest transaction
  and idempotent replay results retain every before/after value.
- Invalid command values rejecting without mutation of an otherwise valid game.
- A seeded 10,000-command mixture with a separate economic ledger and repeated
  gameplay invariants. Compact recovery at command 5,000 must produce exactly
  the same final state and successful command counts as uninterrupted input.

The event buffer retains presentation notifications, not gameplay commands.
Dropping an old effect never drops construction, spending, combat or terrain
transactions. Event storage remains an ordinary JSON array for existing saves.
At capacity, a replacement is prepared before the original is changed, so a
failed copy cannot silently trim history from a rolled-back terrain edit.
Terrain notifications do not duplicate the selection's full changes array in
each retained effect. The exact quote, returned result and saved latest-confirmation
result are preserved independently of that presentation-only summary.

These are host simulation tests. They do not establish pointer delivery, DOM
responsiveness, Android input latency or physical-device performance. Browser
and device acceptance remain separate checks. On the managed Linux Node 24
executor the initial five-test workload completed in about 1.2 seconds; timings
are diagnostic and are not encoded as brittle unit-test thresholds.
