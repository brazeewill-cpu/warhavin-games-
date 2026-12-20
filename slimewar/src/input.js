/** Bounded pointer state. All positions/deltas are CSS pixels, without DOM work. */
export function createPointerController({ threshold = 6, maxPointers = 32 } = {}) {
  if (!Number.isFinite(threshold) || threshold < 0) throw new RangeError('The drag threshold must be finite and nonnegative.');
  if (!Number.isSafeInteger(maxPointers) || maxPointers < 1 || maxPointers > 128) throw new RangeError('Track between 1 and 128 concurrent pointers.');
  const contacts = new Set();
  let gesture = null, blocked = false, overflow = false, dx = 0, dy = 0, hover = null;
  const counts = { events: 0, moves: 0, taps: 0, pans: 0, flushes: 0, canceled: 0, rejected: 0, peakPointers: 0 };
  const id = sample => Number.isSafeInteger(sample?.pointerId) && sample.pointerId >= 0;
  const point = sample => Number.isFinite(sample?.x) && Number.isFinite(sample?.y);
  const empty = () => ({ pan: { x: 0, y: 0 }, hover: null, tap: null, preventDefault: false });
  function stop() {
    if (gesture) counts.canceled++;
    gesture = null; dx = dy = 0;
  }
  function sameContext(context) {
    return !!context && typeof context === 'object'
      && (!gesture || !Object.hasOwn(context, 'token') || Object.is(context.token, gesture.token));
  }
  function sampleMove(sample, context) {
    if (gesture && !sameContext(context)) stop();
    if (sample.pointerType === 'mouse' || !sample.pointerType) {
      hover ??= { x: sample.x, y: sample.y }; hover.x = sample.x; hover.y = sample.y;
    }
    if (!gesture || gesture.id !== sample.pointerId || blocked) return false;
    if (sample.isPrimary === false || Object.hasOwn(sample, 'buttons') && sample.buttons !== 1) {
      stop(); return false;
    }
    const moveX = sample.x - gesture.lastX, moveY = sample.y - gesture.lastY;
    if (!Number.isFinite(moveX) || !Number.isFinite(moveY) || !Number.isFinite(dx + moveX) || !Number.isFinite(dy + moveY)) { counts.rejected++; stop(); return false; }
    if (Math.hypot(sample.x - gesture.startX, sample.y - gesture.startY) > threshold) gesture.moved = true;
    if (gesture.pan) { dx += moveX; dy += moveY; counts.pans++; }
    gesture.lastX = sample.x; gesture.lastY = sample.y;
    return true;
  }
  function drain(context = {}) {
    if (!sameContext(context)) stop();
    const result = empty(); result.pan = { x: dx, y: dy }; result.hover = hover;
    result.preventDefault = !!gesture?.pan;
    dx = dy = 0; hover = null; counts.flushes++;
    return result;
  }
  function move(sample, context = {}) {
    counts.events++; counts.moves++;
    if (!id(sample) || !point(sample)) {
      counts.rejected++; if (id(sample) && gesture?.id === sample.pointerId) stop();
      return { accepted: false, preventDefault: false };
    }
    const accepted = sampleMove(sample, context);
    return { accepted, preventDefault: accepted && !!gesture?.pan };
  }
  return {
    get active() { return contacts.size > 0; },
    down(sample, context = {}) {
      counts.events++;
      const response = { accepted: false, capture: false, preventDefault: false };
      if (!context || typeof context !== 'object' || Object.hasOwn(context, 'pan') && typeof context.pan !== 'boolean') { counts.rejected++; return response; }
      const { pan = false, token } = context;
      if (!id(sample) || !point(sample) || (sample.button ?? 0) !== 0
          || Object.hasOwn(sample, 'buttons') && sample.buttons !== 1) { counts.rejected++; return response; }
      if (contacts.has(sample.pointerId)) return response;
      if (contacts.size >= maxPointers) { overflow = blocked = true; counts.rejected++; stop(); return response; }
      contacts.add(sample.pointerId); counts.peakPointers = Math.max(counts.peakPointers, contacts.size);
      // Capture every tracked contact, including ambiguous secondary contacts,
      // so releasing outside the canvas can still end the quarantine.
      response.capture = true;
      if (contacts.size > 1 || sample.isPrimary === false || overflow) { blocked = true; stop(); return response; }
      if (blocked) return response;
      gesture = { id: sample.pointerId, startX: sample.x, startY: sample.y, lastX: sample.x, lastY: sample.y, moved: false, pan: !!pan, token };
      return { accepted: true, capture: true, preventDefault: !!pan };
    },
    move,
    moveSamples(samples, context = {}) {
      // Browser-owned coalesced samples are consumed immediately and never retained.
      let accepted = false, preventDefault = false;
      if (!samples || typeof samples[Symbol.iterator] !== 'function') { counts.rejected++; return { accepted, preventDefault }; }
      for (const sample of samples) { const result = move(sample, context); accepted ||= result.accepted; preventDefault ||= result.preventDefault; }
      return { accepted, preventDefault };
    },
    up(sample, context = {}) {
      counts.events++;
      if (!id(sample)) { counts.rejected++; return empty(); }
      if (!contacts.has(sample.pointerId)) return empty();
      const tracked = gesture?.id === sample.pointerId;
      if (tracked && (!point(sample) || (sample.button ?? 0) !== 0 || sample.isPrimary === false
          || Object.hasOwn(sample, 'buttons') && sample.buttons !== 0 || !sameContext(context))) { counts.rejected++; stop(); }
      if (tracked && gesture) {
        // The release may contain a final move with no preceding pointermove.
        // buttons is normally zero on pointerup, so it is not a held-button check.
        sampleMove({ ...sample, buttons: 1 }, context);
      }
      const saved = tracked ? gesture : null;
      contacts.delete(sample.pointerId);
      const result = tracked ? drain(context) : empty();
      if (saved && !blocked && !saved.pan && !saved.moved) { result.tap = { x: sample.x, y: sample.y }; counts.taps++; }
      if (tracked) gesture = null;
      if (!contacts.size && !overflow) blocked = false;
      return result;
    },
    cancel(pointerId) {
      if (pointerId === undefined) { contacts.clear(); blocked = overflow = false; stop(); hover = null; return; }
      if (!contacts.has(pointerId)) return;
      contacts.delete(pointerId); if (gesture?.id === pointerId) stop();
      if (!contacts.size && !overflow) blocked = false;
    },
    flush: drain,
    getStats() { return { ...counts, activePointers: contacts.size, active: contacts.size > 0, gestureActive: !!gesture, blocked, overflow, pendingPan: dx !== 0 || dy !== 0, pendingHover: hover !== null }; },
  };
}
