// One subscription per focused screen. Unfocused pages see cache revision
// changes on return without doing work when another screen is visible.
const subscribers = new Set();

export function listenForChanges(handler) {
  subscribers.add(handler);
  return () => subscribers.delete(handler);
}

export function notifyChanges(event) {
  subscribers.forEach(handler => handler(event));
}
