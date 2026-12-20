/** View-scoped guards for asynchronous UI operations, without throttling gameplay. */
export function createOperationScope({ maxKeys = 64 } = {}) {
  if (!Number.isSafeInteger(maxKeys) || maxKeys < 1) throw new RangeError('maxKeys must be a positive safe integer.');
  let epoch = { consumed: new Set() };
  const counts = { claimed: 0, pending: 0, completed: 0, failed: 0, stale: 0, duplicate: 0 };

  function capture() {
    const captured = epoch;
    const isCurrent = () => captured === epoch;
    return Object.freeze({
      isCurrent,
      runOnce(key, action) {
        if (!isCurrent()) { counts.stale++; return Promise.resolve({ status: 'stale' }); }
        if (captured.consumed.has(key)) { counts.duplicate++; return Promise.resolve({ status: 'duplicate' }); }
        if (typeof key !== 'string' || !key || key.length > 128 || typeof action !== 'function') {
          return Promise.reject(new TypeError('An operation needs a short nonempty key and an action.'));
        }
        if (captured.consumed.size >= maxKeys) return Promise.reject(new RangeError('This view has reached its operation limit.'));

        // Claim synchronously, before user code can throw, await, or re-enter.
        captured.consumed.add(key);
        counts.claimed++; counts.pending++;
        let result;
        try { result = action({ isCurrent }); }
        catch (error) { result = Promise.reject(error); }
        return Promise.resolve(result).then(
          value => {
            counts.pending--;
            if (!isCurrent()) { counts.stale++; return { status: 'stale' }; }
            counts.completed++;
            return { status: 'completed', value };
          },
          error => {
            counts.pending--;
            if (!isCurrent()) { counts.stale++; return { status: 'stale' }; }
            counts.failed++;
            throw error;
          },
        );
      },
    });
  }

  return Object.freeze({
    capture,
    invalidate() { epoch = { consumed: new Set() }; },
    getStats() { return { ...counts, activeKeys: epoch.consumed.size, maxKeys }; },
  });
}
