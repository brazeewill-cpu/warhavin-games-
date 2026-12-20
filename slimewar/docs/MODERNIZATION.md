# Slimewar modernization standard

Every ten minor versions, review the whole game and its delivery process.
Between reviews, each released update records what changed, how it was
checked and which work is still open. This cadence follows release numbers.
It requires no timer, scheduled job or change to the recurring task.

The first record is [0.80.0](modernization/0.80.0.json). It closes the
0.71–0.80 cycle using the verified 0.70.0 and 0.80.0 deliveries. Earlier
releases keep their original evidence in [the rebuild log](../REBUILD_LOG.md).

| Release | Required record | Next full review |
| --- | --- | --- |
| 0.80.0 | Full review | 0.90.0 |
| 0.80.1 through 0.89.x | Refinement | 0.90.0 |
| 0.90.0 | Full review | 0.100.0 |
| 0.90.1 through 0.99.x | Refinement | 0.100.0 |
| 0.100.0 | Full review | 0.110.0 |
| 1.0.0 | Full review at the new major version | 1.10.0 |

Use stable numeric versions. A patch inherits its current cycle and cannot
stand in for a missing milestone. Within a major version, finish the next
tenth minor before advancing beyond it. A new major starts at its own
`X.0.0` review. Leave published records intact. Tooling or documentation
changes that preserve the released game can reuse the same record.

## Prepare an update

1. Start with the last verified release and review its `open` items. Use
   `npm run dev`, `npm run build` and targeted tests during development.
   Identify which old behaviors must survive and reproduce any defect first.
2. At release time, update `package.json`, both versions in
   `package-lock.json` and Android's `versionName` together. Advance
   `versionCode`. If any shipped web file changes, also advance the numeric
   cache generation at the top of `sw.js`. The cache and Android counters
   are independent. A release can skip unused counter values.
3. Run `npm run modernization:prepare`. It reads the proposed game in memory
   and creates `docs/modernization/<version>.json`. It copies unresolved items
   and adds the six review fields only at a milestone. It leaves the built
   site and existing records untouched. If an unpublished candidate changes,
   running preparation again prints its measured fields and refuses to
   overwrite the notes. Update those fields in the draft after reviewing the
   new changes. For a published version, advance to a new version instead.
4. Fill in `summary` and `verification` with the player or developer impact,
   actual checks, measured results and remaining limitations. Include
   comparisons to the previous update where relevant. Record completed
   work only. For a full review, cover every area below. Keep each unresolved
   item under the same key in `open`. To close it, move the key to
   `resolved` with the fix and evidence that demonstrates the outcome.
5. Run `npm run validate`. For a quick recheck of the record and site alone,
   use `npm run modernization`. Run the applicable browser and native checks
   below and update the evidence before committing. Record the final source
   commit, checks, tradeoffs and next task in `REBUILD_LOG.md`. Preserve the
   prior delivery until both packaging and clean recovery have passed.

## What a full review covers

Use the preceding milestone for cycle-wide comparisons and the last update
for regression checks. Choose improvements that address observed problems.
Keep proven behavior when measurements do not justify a change. State which
items changed, which were retained and why. Carry unverified work forward.

| Record field | Evidence to collect |
| --- | --- |
| `gameplay` | Replay seeded battles and compare outcomes. Check all 100 mission profiles, Flood growth, supply, soldiers, cooldowns and victory rules. Document intentional balance changes and add regression tests. |
| `accessibility` | Exercise touch, keyboard, focus, pause, rapid and stale actions, text sizing, contrast, reduced motion and the tutorial. Record available device and assistive technology results separately. |
| `savesAndOffline` | Restore legacy, automatic, manual and portable saves. Exercise all ten slots, quota failure, reload, Retry and upgrades from the previous worker. Recheck independent installations on one origin. |
| `performance` | Compare a fixed scene or battle on the same setup, including state or pixel parity. Record work counts or repeatable timings and the site, ZIP and APK size deltas. Explain growth and any measured regression. |
| `security` | Review input and storage validation, dependency provenance, current advisory coverage, permissions, origin restrictions, WebView and launcher policies. Record scan date and scope. Resolve confirmed issues or document remaining risk and mitigation. |
| `toolingAndDelivery` | Review runtime and build pins, supported devices, compatibility warnings and obsolete code. Rebuild from clean source and exercise the extracted packages. Verify integrity, signatures, recovery and upgrade behavior. |

## Checks and limits

The existing GitLab validation job runs the same Node check as local
validation. Browser packaging and Android asset staging use it too.
The check compares the proposed inventory digest and byte count with the
record, checks version ordering and metadata, requires review fields and
tracks unresolved items. A failed review stops before replacing the local
site or writing a new package. The checker can verify the presence of notes.
A reviewer must verify that the evidence supports the conclusions.

At a milestone run the [browser suites](../README.md#run-and-verify), the
[Android checks](ANDROID.md) and `npm run test:browser-launcher` where the
required tools are available. For later refinements, repeat checks that
cover affected features and their integration points. Mark unavailable
checks explicitly in the record and keep the corresponding work open.

Use `npm run package:browser` and test the extracted ZIP with
`python3 play.py --check`, then launch with `python3 play.py` on the normal
save origin. Compare the packaged assets with the verified build. Test
`npm run android:build` and check installation and upgrade on an authorized
device when available. Chromium simulations and JVM tests provide separate
evidence from a physical installation. See [readiness](READINESS.md) for
remaining device and accessibility work.
