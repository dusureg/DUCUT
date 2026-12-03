import { packSheets } from '../../engines/packing.js';

// Runs the packing off the main thread so the page stays responsive on large lists.
self.onmessage = (event) => {
  try {
    self.postMessage({ result: packSheets(event.data.input) });
  } catch (error) {
    self.postMessage({ error: { message: error.message, code: error.code ?? 'ERROR', details: error.details ?? [] } });
  }
};
