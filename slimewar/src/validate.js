import { validateState } from './engine.js';

// The restore boundary uses the same schema as the deterministic simulation.
export function validState(state) {
  try { return validateState(state); } catch { return false; }
}

// Effects are transient notifications, never simulation inputs. Discard stored
// effects on every recovery path before the renderer can observe malformed data.
export function restoreState(candidate) {
  return validState(candidate) ? { ...candidate, events: [] } : null;
}
