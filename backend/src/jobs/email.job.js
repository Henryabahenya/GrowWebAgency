const queued = [];

export function enqueueEmailJob(type, payload) {
  // Minimal job abstraction: push into in-memory queue for tests/inspection
  queued.push({ type, payload, queuedAt: new Date().toISOString() });
}

export function lastQueued() {
  return queued[queued.length - 1] ?? null;
}

export function clearQueue() {
  queued.length = 0;
}

export default { enqueueEmailJob, lastQueued, clearQueue };
