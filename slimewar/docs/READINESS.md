# Readiness and scoped accessibility evidence

This register describes verified browser behavior and a compiled Android debug
package, not an Android shipping or legal conformance certification. Native
device acceptance and release preparation remain outstanding.

| Requirement | Current evidence | Remaining gate |
| --- | --- | --- |
| Manual-slot safety and metadata recovery | 21 targeted tests, three before/after source proofs, eight actual IndexedDB/UI scenarios and full 113-scenario browser regression pass; audited native build; slot-label contrast exceeds 4.5:1 in both themes; see MANUAL-SLOTS.md | Physical-device and assistive acceptance; localStorage direct replacements/deletes do not share conditional-write locks |
| Campaign-history read failures | 26 targeted tests, two before and after source reproductions, eight IndexedDB browser scenarios and full 121-scenario regression passed. See CAMPAIGN-HISTORY.md | Physical device and assistive acceptance. Cross-window merging requires a cooperating atomic backend. |
| Battle reports, continuation and seeded retries | 17 copied/bounded debrief tests, 16 first-gap/replay/seed tests, genuine 0.4/0.5 compatibility checks and eight real Chromium result scenarios passed; full 105-scenario regression and audited native build passed; see BATTLE-DEBRIEF.md | Physical-device, assistive and long-session acceptance; ordinary lost-autosave startup policy unchanged |
| Expedition contracts, survival and custom battles | Catalog/simulation/record tests and real browser failure/reload/offline flows | Contract tuning, long survival and installed-device acceptance |
| Local record repair and best-seed replay | Revision-checked atomic archive/repair, explicit removal and replay through pending-result guard; see RECORD-RECOVERY.md | Installed-device storage/clipboard acceptance |
| Defense roster, supply and squad reports | Copied snapshots, 64-row pages, coalesced controls and paused map inspection; see INTELLIGENCE.md | Installed-device navigation and sustained large-army profiling |
| Live Home supply and node quotes | Copied fixed demand/net/flags, exact shared +20% proposals, paused/terminal/overflow/unlimited cases and rapid-input browser acceptance; see HOME-SUPPLY.md | Physical-device usability, large-network and assistive profiling |
| Recycling and tutorial campaign access | Finite refund saturation/save round trip; tutorial 71 atlas rejection while current campaign/replay continuity remains | Broader adversarial-state and progression review |
| Contested flag recovery | All 16 stalled captures won in engine replays. The level 83 offline touch replay matched the manual route and held for 440 seconds. Three new [inspection](BATTLEFIELD-INSPECTION.md) scenarios cover aiming, spending and stale actions. | Physical assistive input and long sessions need testing. |
| Flood coverage | All 2,200 samples matched the earlier engine. The HUD, accessible description and home-defeat report distinguish 79.99% from 80%. See [board pass performance](BOARD-PASS-PERFORMANCE.md). | Check spoken feedback in TalkBack and measure phone battery use. |
| Flood source status | Verified an offline 440-second hold, a paused slot with one second to reformation, the live return and a 60 Hz Canvas boundary. See [Flood liquid and elevation](FLOOD.md). | Physical-device and screen reader checks remain open. |
| Objective visibility | The centered map and timer fit in 66 browser layouts. A full offline hold restored at five seconds and won at 440. The level 100 scouting preview fits at 320 × 700 with large text. See [input](INPUT.md) and [the hold test](../scripts/hold-browser.cjs). | Check physical touch and assistive technology, including a late capture during rotation. |
| Capture zone in Mission briefing | Live ring, fractional soldier positions, stale controls, follow-up taps, keyboard and paused reload. Chromium checked all nine tiles at 320 and 390 CSS pixels with large text and high contrast. See [inspection](BATTLEFIELD-INSPECTION.md). | Physical touch, TalkBack and Switch Access |
| Paused tile inspection and landmark navigation | Copied terrain/Flood/unit/path facts, paused touch/keyboard and real node navigation, bounded input and offline browser acceptance; see BATTLEFIELD-INSPECTION.md | Physical touch, assistive technology and sustained large-army input profiling |
| Cursor reset and accessible action hints | Real 0.10.0 offscreen-build reproduction, new-run/restart/load reset, coordinate and mode descriptions | Broader hardware navigation/usability evaluation |
| Guided tutorial practice | Five state-derived goals, paused map/control navigation, legacy tutorial reconstruction and real mobile/save/offline browser coverage; see GUIDED-PRACTICE.md | Physical touch, TalkBack/Switch Access and human learning evaluation |
| Dense live-soldier routing | Bounded per-phase reuse; complete baseline-state parity; 2,500-soldier fixture performs 500 searches instead of 2,500; see SOLDIER-ROUTING.md | Device CPU, sustained combat and input latency profiling |
| Idle Canvas and overview work | 180 delivered callbacks produce zero unchanged paints/HUD refreshes; active waves, paused inputs, lifecycle saves and 1,000-command burst pass in Chromium; see IDLE-RENDERING.md | Physical-device CPU, battery and sustained input measurements |
| Flood generation integrity | Immutable rejection of negative/overflowing current and future generation; rounded-clock boundary and genuine legacy fingerprints | Broader adversarial-world and fluid-volume review |
| Malformed simulation clock recovery | Bounded restore/direct-tick timer guards, child timeout regressions and legacy fingerprints | Broader adversarial save review |
| Optional build preview and safe allocation | Shared authoritative quotes, current-state confirmation, static range/status markers and ID guards; see BUILD-PLANNING.md | Installed-device input/lifecycle and accessibility acceptance |
| Portable run checkpoints | Bounded versioned codes, CRC32, preview/confirmation, paused adoption and protected local profile; see PORTABLE-SAVES.md | Physical Android clipboard/large-code handling and full-profile migration |
| Defeat-counter integrity | Restore/direct-action guards, monotonic saturation and legacy fingerprints | Broader adversarial-state review |
| 100 levels, 20,000 tiles each | Automated generation/objective tests | Long campaign balance on hardware |
| Ten regional layouts and expanded tactics | All-map connectivity/invariant tests; chain/repair/signal/priority/rally checks; genuine 0.4 full-state continuation | New-defense balance and long missions on hardware |
| Correct and recoverable campaign completion | First-outcome regressions; actual browser progress-write failure, retry and won-checkpoint reload | Native process-death and storage-failure acceptance |
| Economy, ten defenses, soldiers, foundry, terrain | Engine/JSON tests, browser terrain/tactical flows and real manual-save recovery | More sustained combat/device coverage |
| Ten manual slots and automatic resume | Real IndexedDB stress/reload; browser native-hook and delayed-startup recovery | Actual Android lifecycle/process-death tests |
| 2D camera and touch mapping | Nine camera tests, six sizes across 100 levels and 24 Chromium opening views. Rotation keeps manual pan and zoom. | Physical screen density, rotation and touch latency |
| Battle controls and focus | 66 layouts including large text and high contrast. All 24 pause checks kept the board still. Map and Orders retained drafts. Six late activations preserved resources. See [input](INPUT.md). | TalkBack, Switch Access and sustained phone input |
| Offline campaign continuation | Two touch runs from the extracted ZIP reached level 3 offline and loaded slot 10 with campaign progress intact. The smaller viewport also exercised rotation and accessibility preferences. | Device process death and native accessibility acceptance |
| Rapid input and asynchronous recovery | 46 additional Node checks; eleven Chromium stress scenarios, including 1,000 commands, 10,000 pan movements and injected failures | Sustained physical-device input, memory and latency profiling |
| Accessible menus and alternative inputs | Native Space/Enter activation, preserved shortcuts, labels, focus, keyboard path descriptions, non-drag pan buttons | TalkBack/Switch Access and disabled-user testing |
| Sensory settings | Saved high-contrast/text/motion/flash/palette options | Full contrast/zoom/focus audit |
| Capture area | All nine tiles worked with large text and high contrast at 320 and 390 pixels. Paused inspection retained resources and time. | Physical assistive technology and late-level play |
| Offline | An online visit restored all 36 verified URLs after eviction and a cold start. Automatic and manual saves survived the next offline restart. The APK bundles its assets without Internet permission. | [Recovery limits](OFFLINE-RECOVERY.md) and Android installed-app launch and lifecycle |
| Terrain-height physics/water/Flood | Height-aware routes, conserved Flood liquid-head solver, separate buoyancy/current/collision test scene | Device profiling, deeper balance and terrain/water usability testing |
| Android APK/AAB | Debug APK assembled; 3 JVM policy tests and lint pass | Installation, device acceptance, release identity/signing, AAB/store review |
| GitLab delivery | Local staged Git source; remote authentication unavailable | Inspect actual repository, push review branch, merge request and CI |

Engineering guidance reviewed in this conversation on 2026-11-07:

- [W3C WCAG 2.2 dragging alternatives](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html): direction buttons and coordinate navigation avoid a drag requirement.
- [W3C WCAG 2.2 target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html): controls use a chosen 48-CSS-pixel minimum.
- [Android accessibility guidance](https://developer.android.com/guide/topics/ui/accessibility/apps): labels, larger controls and visual/sensory alternatives inform the design; CSS pixels alone do not prove native dp behavior.
- [DOJ Title II web/mobile fact sheet](https://www.ada.gov/resources/2024-03-08-web-rule/): applies to covered state/local government services; applicability to this game's eventual provider/distribution is unresolved.

WCAG 2.2 AA is an engineering objective. Full applicable legal obligations depend
on the actual provider and distribution context. Human accessibility evaluation
and appropriate legal applicability review remain outstanding. No universal
"ADA certification", WCAG conformance or Google Play readiness is claimed.

On 2026-11-08 the owner renamed the enemy to Flood throughout future development.
W3C APG button keyboard interaction was rechecked; native Space/Enter activation
now has real-browser regressions. Full assistive-technology acceptance is still
NOT RUN. The water test scene is a development demonstration of explicit sample
body parameters, not evidence that the campaign Flood is a buoyant rigid body.
