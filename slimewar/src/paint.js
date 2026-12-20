/** Constant-size invalidation for successful Canvas paints, independent of I/O. */
const MAX_SIGNATURE_FIELDS = 128;
function checkedSignature(signature) {
  if (!Array.isArray(signature) || signature.length > MAX_SIGNATURE_FIELDS) throw new TypeError('A render signature must be an array of at most 128 fields.');
  return signature;
}
function sameSignature(a, b) {
  if (a === null || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (!Object.is(a[index], b[index])) return false;
  return true;
}

export function createRenderGate() {
  let dirty = true, painted = null, hadEffects = false;
  const stats = { checks: 0, draws: 0, skips: 0, invalidations: 0, maxPending: 1 };
  return {
    invalidate() {
      const changed = !dirty;
      dirty = true; stats.invalidations++;
      return changed;
    },
    needsDraw({ hidden = false, active = false, effects = false, signature = [] } = {}) {
      checkedSignature(signature); stats.checks++;
      const needed = !hidden && (dirty || active || effects || hadEffects || !sameSignature(painted, signature));
      if (!needed) stats.skips++;
      return needed;
    },
    commit({ signature = [], effects = false } = {}) {
      // Commit only after drawing succeeds; reads/failed paints never clear work.
      painted = checkedSignature(signature).slice();
      dirty = false; hadEffects = !!effects; stats.draws++;
    },
    getStats() { return { ...stats, pending: dirty ? 1 : 0, hadEffects }; },
  };
}
