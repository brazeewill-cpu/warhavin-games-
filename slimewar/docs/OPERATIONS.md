# Asynchronous menu operation guards

`createOperationScope()` in `src/operations.js` protects view-owned asynchronous
work. It does not debounce tower placement or other legitimate gameplay commands.

```js
const menus = createOperationScope();
menus.invalidate(); // Every new render, confirmation, close or run transition.
const view = menus.capture();
await view.runOnce('confirm', async ({ isCurrent }) => {
  const loaded = await store.loadSlot(index);
  if (!isCurrent()) return;
  applyLoadedState(loaded);
});
```

`capture()` returns a frozen token with `isCurrent()` and
`runOnce(key, action)`. Tokens captured in the same view share consumed keys.
`runOnce` claims its key synchronously and invokes the action immediately, so
an action can capture the state intended at activation. Its Promise resolves
to `{status:'completed', value}`, `{status:'duplicate'}` or `{status:'stale'}`.
Real synchronous/asynchronous errors reject while the originating view is current;
stale failures resolve as cancellation, avoiding irrelevant errors in a newer view.

A claimed key stays consumed after success or failure. Retrying requires a new
deliberate confirmation/view, created by invalidating and capturing again. This
prevents duplicate execution when a write succeeded but a later UI step failed.
The default limit is 64 distinct keys per view (`maxKeys` is configurable).
Invalid calls and capacity errors reject without dispatch. Invalidation drops
the current key set; the scope holds no registry of historical view tokens.
`getStats()` exposes numerical counts and current capacity without retaining
actions or payloads.

The caller must check `isCurrent()` after every asynchronous boundary before
mutating game state or current DOM. Invalidation cannot undo a write already
sent to storage or cancel an arbitrary Promise. It also does not itself bound
already dispatched I/O across different views; save scheduling and UI operation
backpressure address those separately. If a successful action changes its own
view, its final result is `stale` because the originating view no longer exists;
the side effect already committed is not rolled back.

Seven tests cover 1,000 repeated confirmations, stale dispatch/completion/errors,
newer state preservation, sync/async errors, retry policy, reentrancy, isolation
and bounded current-view key storage. Real delayed-storage browser scenarios
remain the controller's integration acceptance gate.
