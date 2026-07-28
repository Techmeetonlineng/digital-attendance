import { apiFetch } from "../api/client";

const QUEUE_KEY = "attendance_offline_queue";

function readQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeQueue(queue) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function queueLength() {
  return readQueue().length;
}

export function enqueueCheckin(item) {
  const queue = readQueue();
  queue.push(item);
  writeQueue(queue);
  return queue.length;
}

/**
 * Flushes the offline queue against POST /attendance/sync. Each item
 * is re-validated independently by the backend — a token that expired
 * while the device was offline comes back "flagged," not silently
 * dropped — so this always clears the local queue on a successful
 * round trip regardless of per-item outcome; only a network failure
 * leaves the queue intact for the next attempt.
 */
export async function syncOfflineQueue() {
  const queue = readQueue();
  if (queue.length === 0) return { synced: 0, results: [] };

  const data = await apiFetch("/attendance/sync", {
    method: "POST",
    body: { items: queue },
  });
  writeQueue([]);
  return { synced: queue.length, results: data.results || [] };
}
