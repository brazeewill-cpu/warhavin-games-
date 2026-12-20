/** Bounded latest-state autosaves. Explicit manual saves must bypass this queue. */
export function createCheckpointScheduler({
  write, delay = 75, maxWait = 500, onSettled = () => {},
  now = () => performance.now(), setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  if (typeof write !== 'function' || typeof onSettled !== 'function'
      || typeof now !== 'function' || typeof setTimer !== 'function' || typeof clearTimer !== 'function') {
    throw new TypeError('Checkpoint callbacks must be functions.');
  }
  if (!Number.isFinite(delay) || !Number.isFinite(maxWait) || delay < 0 || maxWait < delay) {
    throw new RangeError('Checkpoint delay must be nonnegative and at most maxWait.');
  }
  let generation = 0, sequence = 0, active = null, pending = null, reset = null;
  let timer = null, timerDue = null, closing = false, closed = false, closePromise = null;
  const stats = { requests: 0, coalesced: 0, captures: 0, writes: 0, completed: 0,
    failed: 0, canceled: 0, resetRequests: 0, resets: 0, canceledResets: 0,
    observerErrors: 0, maxPending: 0, maxInFlight: 0, maxQueuedResets: 0,
    lastError: null, lastObserverError: null };

  function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    // Observe internally without changing the original caller-visible rejection.
    promise.catch(() => {});
    return { promise, resolve, reject };
  }
  const errorOf = error => error instanceof Error ? error : new Error(String(error));
  function ensureOpen() { if (closing || closed) throw new Error('The checkpoint scheduler is closed.'); }
  function stopTimer() {
    if (timer !== null) clearTimer(timer);
    timer = timerDue = null;
  }
  function canceled(job, reason) {
    if (!job) return;
    job.kind === 'write' ? stats.canceled += job.count : stats.canceledResets++;
    job.deferred.resolve({ ok: false, canceled: true, reason, kind: job.kind,
      tag: job.tag, generation: job.generation, sequence: job.sequence, current: false });
  }
  function finish(job, error, result) {
    const current = job.generation === generation;
    if (job.kind === 'write') {
      if (error) { stats.failed++; stats.lastError = error.message; }
      else { stats.completed++; stats.lastError = null; }
      if (current) {
        try {
          const observation = onSettled({ ok: !error, error, result, tag: job.tag,
            generation: job.generation, sequence: job.sequence, current });
          Promise.resolve(observation).catch(observerError => {
            stats.observerErrors++; stats.lastObserverError = errorOf(observerError).message;
          });
        }
        catch (observerError) { stats.observerErrors++; stats.lastObserverError = errorOf(observerError).message; }
      }
    } else if (!error) stats.resets++;
    if (error) job.deferred.reject(error);
    else job.deferred.resolve({ ok: true, kind: job.kind, result, tag: job.tag,
      generation: job.generation, sequence: job.sequence, current: job.generation === generation });
    active = null;
    pump();
  }
  function run(job) {
    stopTimer(); active = job; stats.maxInFlight = Math.max(stats.maxInFlight, 1);
    let operation;
    try {
      if (job.kind === 'write') {
        stats.captures++;
        const snapshot = job.factory(); job.factory = null;
        if (snapshot && typeof snapshot.then === 'function') {
          Promise.resolve(snapshot).catch(() => {});
          throw new TypeError('Checkpoint factories must return synchronous snapshots.');
        }
        stats.writes++;
        // The writer must snapshot synchronously before its first await.
        operation = write(snapshot, { tag: job.tag, generation: job.generation, sequence: job.sequence });
      } else { operation = job.after(); job.after = null; }
    } catch (error) { finish(job, errorOf(error)); return; }
    Promise.resolve(operation).then(result => {
      let error = null;
      try {
        if (result?.ok === false || result?.durable === false) {
          error = new Error(result.reason || 'The checkpoint writer did not confirm persistence.');
        }
      } catch (invalidResult) { error = errorOf(invalidResult); }
      finish(job, error, result);
    }, error => finish(job, errorOf(error)));
  }
  function pump() {
    if (active) return;
    if (reset) { const next = reset; reset = null; run(next); return; }
    if (!pending) { stopTimer(); return; }
    const due = Math.min(pending.lastAt + delay, pending.firstAt + maxWait);
    if (pending.urgent || due <= now()) {
      const next = pending; pending = null; run(next); return;
    }
    if (timer !== null && timerDue === due) return;
    stopTimer(); timerDue = due;
    timer = setTimer(() => { timer = timerDue = null; pump(); }, Math.max(0, due - now()));
  }
  function request(factory, { tag = null, urgent = false } = {}) {
    ensureOpen();
    if (typeof factory !== 'function') throw new TypeError('A lazy checkpoint factory is required.');
    const at = now(); stats.requests++; sequence++;
    if (pending) {
      pending.factory = factory; pending.tag = tag; pending.sequence = sequence;
      pending.lastAt = at; pending.urgent ||= !!urgent; pending.count++; stats.coalesced++;
    } else {
      pending = { kind: 'write', factory, tag, generation, sequence, count: 1,
        firstAt: at, lastAt: at, urgent: !!urgent, deferred: deferred() };
      stats.maxPending = 1;
    }
    // Save the shared promise before pump can synchronously consume the batch.
    const promise = pending.deferred.promise; pump(); return promise;
  }
  /** Start the latest currently queued checkpoint; later requests form a new batch. */
  function flush() {
    if (closed) return closePromise || Promise.resolve({ ok: true, closed: true });
    if (pending) {
      const promise = pending.deferred.promise; pending.urgent = true; pump(); return promise;
    }
    if (reset) { const promise = reset.deferred.promise; pump(); return promise; }
    return active?.deferred.promise || Promise.resolve({ ok: true, idle: true });
  }
  /** Cancel queued work. Optional idempotent reset runs before new-generation writes. */
  function invalidate({ after } = {}) {
    ensureOpen();
    if (after !== undefined && typeof after !== 'function') throw new TypeError('Checkpoint reset must be a function.');
    generation++; stopTimer();
    canceled(pending, 'invalidated'); pending = null;
    canceled(reset, 'superseded reset'); reset = null;
    if (after) {
      reset = { kind: 'reset', after, generation, sequence, deferred: deferred() };
      stats.resetRequests++; stats.maxQueuedResets = 1;
      const promise = reset.deferred.promise; pump(); return promise;
    }
    // This barrier covers the old operation only, not requests submitted later.
    return active ? active.deferred.promise.then(() => undefined, () => undefined) : Promise.resolve();
  }
  function close({ flush: save = true } = {}) {
    if (closePromise) return closePromise;
    closing = true;
    let barrier;
    if (save) barrier = flush();
    else {
      generation++; stopTimer(); canceled(pending, 'closed'); pending = null;
      canceled(reset, 'closed'); reset = null;
      barrier = active?.deferred.promise || Promise.resolve();
    }
    closePromise = Promise.resolve(barrier).then(result => {
      stopTimer(); closed = true; return result;
    }, error => { stopTimer(); closed = true; throw error; });
    closePromise.catch(() => {});
    return closePromise;
  }
  return { request, flush, invalidate, close,
    getStats: () => ({ ...stats, generation, sequence, pending: pending ? 1 : 0,
      inFlight: active ? 1 : 0, queuedResets: reset ? 1 : 0,
      pendingBatchSize: pending?.count || 0, timerScheduled: timer !== null,
      closing, closed }),
  };
}
