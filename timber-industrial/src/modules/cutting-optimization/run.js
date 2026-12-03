import { packSheets, PackingError } from '../../engines/packing.js';

function createWorker() {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

/**
 * Runs the packing in a Web Worker. If workers are unavailable, or the worker itself fails to load,
 * the same code runs on the main thread. Invalid requests reject with a PackingError either way.
 */
export function runPacking(input, { makeWorker = createWorker } = {}) {
  return new Promise((resolve, reject) => {
    const inline = () => {
      try {
        resolve(packSheets(input));
      } catch (error) {
        reject(error);
      }
    };
    const worker = makeWorker();
    if (!worker) {
      inline();
      return;
    }
    worker.onmessage = (event) => {
      worker.terminate();
      if (event.data.error) {
        reject(new PackingError(event.data.error.message, event.data.error.code, event.data.error.details));
      } else {
        resolve(event.data.result);
      }
    };
    worker.onerror = () => {
      worker.terminate();
      inline();
    };
    worker.postMessage({ input });
  });
}
