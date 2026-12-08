/**
 * IndexedDB schema: store definitions and versioned migrations.
 *
 * Rules:
 * - Every record uses `id` (a non-empty string) as its key.
 * - Never edit an existing migration. Add a new one with a higher version instead, and put the stores it creates
 *   in their own list (STORES_V1 is frozen history: it must keep describing exactly what migration 1 created).
 * - DB_VERSION must equal the highest migration version.
 *
 * History:
 *   1  the fifteen stores of the specification
 *   2  `calculations`: saved inputs of the timber, log and material calculators
 */
export const DB_NAME = 'timber-industrial';
export const DB_VERSION = 2;

/** Each store lists the properties it indexes. */
const STORES_V1 = Object.freeze({
  projects: { indexes: ['status', 'updatedAt'] },
  timberSpecies: { indexes: ['commonName', 'scientificName'] },
  plywood: { indexes: ['manufacturer', 'country'] },
  industrialPanels: { indexes: ['category', 'manufacturer'] },
  materials: { indexes: ['category'] },
  layeredMaterials: { indexes: ['name'] },
  sheetInventory: { indexes: ['materialId', 'status'] },
  parts: { indexes: ['projectId', 'materialId'] },
  cutLists: { indexes: ['projectId'] },
  cuttingLayouts: { indexes: ['projectId'] },
  offcuts: { indexes: ['materialId', 'status'] },
  suppliers: { indexes: ['name'] },
  costRecords: { indexes: ['projectId'] },
  settings: { indexes: [] },
  projectVersions: { indexes: ['projectId', 'createdAt'] },
});

const STORES_V2 = Object.freeze({
  calculations: { indexes: ['tool', 'projectId', 'updatedAt'] },
});

export const STORES = Object.freeze({ ...STORES_V1, ...STORES_V2 });

export const STORE_NAMES = Object.freeze(Object.keys(STORES));

/** The schema version that introduced a store. A store that is not listed has existed since version 1. */
export const STORE_SINCE = Object.freeze({ calculations: 2 });

function createStores(db, definitions) {
  for (const [name, definition] of Object.entries(definitions)) {
    if (db.objectStoreNames.contains(name)) continue;
    const store = db.createObjectStore(name, { keyPath: 'id' });
    for (const index of definition.indexes) {
      store.createIndex(index, index, { unique: false });
    }
  }
}

export const MIGRATIONS = Object.freeze([
  {
    version: 1,
    description: 'Create the initial object stores and their indexes',
    up(db) {
      createStores(db, STORES_V1);
    },
  },
  {
    version: 2,
    description: 'Add the calculations store (saved calculator inputs). Existing data is not touched.',
    up(db) {
      createStores(db, STORES_V2);
    },
  },
]);
