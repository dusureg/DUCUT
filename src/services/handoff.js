/**
 * A one-time hand-over from one page to another within the open app (parts -> cutting sketch). It lives in memory
 * only: it is gone after one take or when the page is reloaded, and nothing is written to storage.
 */
let pending = null;

export function setCuttingHandoff(job) {
  pending = job;
}

export function takeCuttingHandoff() {
  const job = pending;
  pending = null;
  return job;
}
