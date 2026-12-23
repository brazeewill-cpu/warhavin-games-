# Pointer input under rapid interaction

`src/input.js` separates pointer bookkeeping from DOM reads, camera updates and
game commands. It keeps one active gesture, at most 32 tracked contacts by
default, one accumulated pan displacement and one latest mouse-hover position.
It does not retain a list of move events or debounce independent taps.

```js
const pointers = createPointerController({ threshold: 6 });
// Samples use CSS pixels relative to the canvas, not backing-store pixels.
const sample = { pointerId: event.pointerId, x, y,
  pointerType: event.pointerType, button: event.button,
  buttons: event.buttons, isPrimary: event.isPrimary };
const press = pointers.down(sample, { pan: panMode, token: inputRevision });
if (press.capture) canvas.setPointerCapture(event.pointerId);
// For each move (or moveSamples for browser coalesced events):
pointers.move(sample, { token: inputRevision });
// Once per animation frame, apply motion and hover through the current camera:
const frame = pointers.flush({ token: inputRevision });
// Apply frame.pan, then transform frame.hover if present.
// On release, up flushes the final displacement before exposing a possible tap:
const release = pointers.up(sample, { token: inputRevision });
// Apply release.pan, then transform release.tap and perform one action if present.
```

`down` returns `{accepted, capture, preventDefault}`. Capture **every** contact
whose `capture` is true, including rejected secondary gestures. This allows an
outside release to clear the multitouch quarantine. `move`/`moveSamples` return
`{accepted, preventDefault}`. `flush`/`up` return
`{pan:{x,y}, hover:null|{x,y}, tap:null|{x,y}, preventDefault}`. Returned points
are independent snapshots. Flushing twice never repeats motion or taps.

All accepted taps are distinct; a rapid sequence can issue multiple legitimate
commands. The simulation still decides whether a command is affordable or valid.
A move beyond six CSS pixels permanently makes that press a drag, including an
out-and-back sequence or a final displacement delivered only by `pointerup`.
Pan mode never places a tower. Browser coalesced samples may be supplied to
`moveSamples`; they are consumed immediately without retaining their array.

Increment the context token, or call `cancel()`, when changing tools, opening a
menu, pausing, loading/restarting, resizing, zooming or moving the camera through
another control. A stale token cancels its gesture and discards unflushed stale
pan rather than interpreting old input in a new view. A controller's own delivered
pan should not increment the token. Lifecycle suspension/blur must call
`cancel()`. Use `cancel(pointerId)` for `pointercancel`/`lostpointercapture`; an
unrelated ID cannot cancel another contact. Late releases after cancellation
cannot activate anything.

`active` remains true while any tracked contact is down, including ambiguous
contacts, so camera follow can wait for all fingers to lift. `getStats()` also
exposes `gestureActive`, bounded contact counts and event/delivery counters for
stress verification. Multiple contacts cancel the current gesture and prevent
building until every tracked contact releases. This is safe cancellation, not
an implementation of pinch zoom; existing zoom buttons/wheel remain available.
Nonprimary presses, button chords, invalid points, mismatched releases and
nonfinite displacement are rejected. Real move events with `button:-1` and
`buttons:1` remain valid; release normally uses `button:0, buttons:0`.
If a release supplies a nonzero button mask, the controller cancels it even if
no intervening move exposed the chord. A rejected secondary-button press cannot
turn the later primary-button release into a build command.

If a malformed stream exceeds the concurrent-contact limit, the controller
enters a bounded overflow quarantine until `cancel()` explicitly resets it.
This avoids guessing whether untracked contacts are still down. Legitimate
sequential rapid taps never fill this limit. The host must retain its lifecycle
and menu cancellation paths; no input controller can infer missing OS events.

Twelve Node regressions cover 1,000 rapid taps, 10,000 pan moves with final-release
motion, coalesced samples, hover ownership, primary/secondary interleavings,
context changes, cancellation, invalid data and bounded overflow. They do not
establish Android touch latency or real-device pointer behavior. Browser and
Android acceptance remain separate integration checks.

## Confirming a command after a press

For actions bound by `bindIntent`, the visible target and the command panel
must still match when the browser sends the click. A valid pointer release
holds one copy of the original press context until activation. Each click
consumes that copy. A canceled release, a different pointer, a new run,
changing panels, opening a menu, pausing or leaving the app can invalidate
a press. This includes leaving and returning to the same panel or resuming
before the click arrives. Keyboard and assistive clicks with zero detail
keep their own activation path.

The planning browser regression changes the view in a release listener
and checks that Chromium delivered the native click. A 73-resource upgrade
previously took 930 resources down to 857. The stale mouse, touch, pause,
Enter and Space cases now leave the saved battle intact. The Space press
survives all keyup listeners until the native click can recheck its target.
Leaving and refocusing a button during Enter cancels the old action.
The cancellation expires before a later assistive activation.
The next deliberate tap spends 73. A fresh Space buys the next upgrade
once at its new price.

## Reading the objective during play

The controls and objective share one sticky container. The same
`#objective-value` and progress element stay on screen for Map and Orders.
The mission strip carries the full goal. The objective group uses it as
its accessible name. Its changing value describes the progress meter.
The timer has no live region, so it cannot interrupt instructions with
a fresh announcement each second.

The combined height sets the scroll margin for the tools, keyboard focus
and battlefield. On short screens it also limits the map height. Below
421 CSS pixels the progress bar runs along the bottom edge of the label.
The text and progress stay outside the canvas and accept no commands.
Keep the map clear of the whole strip when changing header spacing.

The scouting controls can become visible as the briefing closes, before
the next frame draws. Show the instructions before centering the frame.
If the map and instructions together are taller than the available space,
bring the map back into view with the smallest scroll. The compact
scouting layout keeps the 48-pixel Resume action at 320 × 700 with large
text. The level 100 pulse test checks this before touching the map.

After each simulation step the game already knows if the flag is occupied
and contested. The display reuses those results. Commands and newly loaded
saves can change the ring before simulation resumes, so they invalidate
the displayed status. The next render reads the current ring once when
needed. Holding time always comes from the game clock. No display state
is written to a checkpoint.

Run `npm run test:inspection-browser` to check visibility at normal and
larger text sizes. The test samples the element at the label's center,
checks both edges of the map and verifies that each navigation button
has at least 48 CSS pixels in each dimension. The level 83 case checks
the paused timer and progress after zoom, rotation and reload. Another
case checks a contested ring before its first tick and switches between
capture, assault and timed survival.

## Mission help from the battle bar

The Help button beside the live objective opens the mission briefing on
active campaign and replay missions. It pauses battle time and preserves the
reserve. Use the briefing to scout near the source or find out how to clear a
contested flag. Close it to return focus to Help and stay paused. During an active wave,
choose **Resume battle** to return focus to the battlefield and continue.
On the narrowest screens, the decorative flag icon yields space to keep
the objective text and Help visible together.
