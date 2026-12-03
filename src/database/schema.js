/**
 * IndexedDB schema: store definitions and versioned migrations.
 *
 * Rules:
 * - Every record uses `id` (a non-empty string) as its key.
 * - Never edit an existing migration. Add a new one with a higher version instead.
 * - DB_VERSION must equal the highest migration version.
 */
export const DB_NAME = 'timber-industrial';
export const DB_VERSION = 1;

/** Each store lists the properties it indexes. */
export const STORES = Object.freeze({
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

export const STORE_NAMES = Object.freeze(Object.keys(STORES));

export const MIGRATIONS = Object.freeze([
  {
    version: 1,
    description: 'Create the initial object stores and their indexes',
    up(db) {
      for (const [name, definition] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        const store = db.createObjectStore(name, { keyPath: 'id' });
        for (const index of definition.indexes) {
          store.createIndex(index, index, { unique: false });
        }
      }
    },
  },
]);
