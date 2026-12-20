/** Bounded, transient presentation notifications. Gameplay commands are never queued here. */
export const EVENT_LIMIT = 300;

export function emitEvent(state, event) {
  const events = state.events;
  if (!Array.isArray(events)) throw new TypeError('Game effects must be an array.');
  if (events.length < EVENT_LIMIT) {
    events.push(event);
  } else {
    // Prepare the replacement before touching the original. A failed allocation
    // or assignment cannot trim events from an otherwise rolled-back command.
    const next = events.slice(-(EVENT_LIMIT - 1));
    next.push(event);
    state.events = next;
  }
  return event;
}
