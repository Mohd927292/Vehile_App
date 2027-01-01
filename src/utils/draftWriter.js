// Keep the newest pending snapshot while a storage write is in flight.
// This preserves ordering without queueing a full form serialization per keypress.
export function createDraftWriter(write) {
  let pending;
  let running = null;
  const flush = () => running || Promise.resolve();
  const enqueue = data => {
    pending = data;
    if (!running) {
      running = Promise.resolve().then(async () => {
        try {
          while (pending !== undefined) {
            const snapshot = pending;
            pending = undefined;
            try {
              await write(snapshot);
            } catch (error) {
              // A newer snapshot can still recover from a transient failed write.
              if (pending === undefined) throw error;
            }
          }
        } finally {
          running = null;
        }
      });
    }
    return running;
  };
  return { enqueue, flush };
}
