import { DB_NAME, DB_VERSION, MIGRATIONS, STORE_NAMES } from './schema.js';

export class DatabaseError extends Error {
  constructor(message, code, options) {
    super(message, options);
    this.name = 'DatabaseError';
    this.code = code;
  }
}

/** Checks migration order and bounds. Throws DatabaseError on any problem. */
export function validateMigrations(migrations, targetVersion) {
  if (!Array.isArray(migrations)) {
    throw new DatabaseError('Migrations must be an array', 'INVALID_MIGRATIONS');
  }
  let previous = 0;
  for (const migration of migrations) {
    if (!Number.isInteger(migration?.version) || migration.version <= previous) {
      throw new DatabaseError('Migration versions must be strictly increasing positive integers', 'INVALID_MIGRATIONS');
    }
    if (typeof migration.up !== 'function') {
      throw new DatabaseError(`Migration ${migration.version} has no up() function`, 'INVALID_MIGRATIONS');
    }
    previous = migration.version;
  }
  if (previous > targetVersion) {
    throw new DatabaseError(`Migration ${previous} exceeds target version ${targetVersion}`, 'INVALID_MIGRATIONS');
  }
  return true;
}

/** Applies every migration with oldVersion < version <= newVersion, in order. */
export function runMigrations(db, transaction, oldVersion, newVersion, migrations) {
  validateMigrations(migrations, newVersion);
  for (const migration of migrations) {
    if (migration.version > oldVersion && migration.version <= newVersion) {
      migration.up(db, transaction);
    }
  }
}

/**
 * Opens (and upgrades) the database.
 * @param {{ name?: string, version?: number, migrations?: object[], factory?: IDBFactory }} [options]
 * @returns {Promise<Database>}
 */
export async function openDatabase({
  name = DB_NAME,
  version = DB_VERSION,
  migrations = MIGRATIONS,
  factory = globalThis.indexedDB,
} = {}) {
  validateMigrations(migrations, version);
  if (!factory) {
    throw new DatabaseError('IndexedDB is not available in this environment', 'UNAVAILABLE');
  }

  const idb = await new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = (event) => {
      try {
        runMigrations(request.result, request.transaction, event.oldVersion, version, migrations);
      } catch (error) {
        request.transaction.abort();
        reject(new DatabaseError(`Migration failed: ${error.message}`, 'MIGRATION_FAILED', { cause: error }));
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new DatabaseError(`Failed to open database "${name}"`, 'OPEN_FAILED', { cause: request.error }));
    request.onblocked = () => reject(new DatabaseError('Database upgrade is blocked by another open tab', 'BLOCKED'));
  });

  return new Database(idb);
}

/** Thin, promise-based wrapper around an IDBDatabase. Every call runs in its own transaction. */
export class Database {
  #idb;

  constructor(idb) {
    this.#idb = idb;
  }

  get name() {
    return this.#idb.name;
  }

  get version() {
    return this.#idb.version;
  }

  get storeNames() {
    return [...this.#idb.objectStoreNames];
  }

  close() {
    this.#idb.close();
  }

  #assertStore(storeName) {
    if (!STORE_NAMES.includes(storeName)) {
      throw new DatabaseError(`Unknown store "${storeName}"`, 'UNKNOWN_STORE');
    }
  }

  #assertRecord(record) {
    if (record === null || typeof record !== 'object' || Array.isArray(record)) {
      throw new DatabaseError('Record must be a plain object', 'INVALID_RECORD');
    }
    if (typeof record.id !== 'string' || record.id.trim() === '') {
      throw new DatabaseError('Record id must be a non-empty string', 'INVALID_ID');
    }
  }

  #assertId(id) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new DatabaseError('Record id must be a non-empty string', 'INVALID_ID');
    }
  }

  /** Runs `operation(objectStore)` in one transaction and resolves with its result once committed. */
  #run(storeName, mode, operation) {
    this.#assertStore(storeName);
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = this.#idb.transaction(storeName, mode);
      } catch (cause) {
        reject(new DatabaseError(`Cannot open ${mode} transaction on "${storeName}"`, 'TRANSACTION_FAILED', { cause }));
        return;
      }

      let result;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () =>
        reject(new DatabaseError(`Transaction on "${storeName}" was aborted`, 'ABORTED', { cause: transaction.error }));

      try {
        const request = operation(transaction.objectStore(storeName));
        request.onsuccess = () => {
          result = request.result;
        };
      } catch (cause) {
        try {
          transaction.abort();
        } catch {
          // transaction already finished
        }
        reject(new DatabaseError(`Operation on "${storeName}" failed: ${cause.message}`, 'OPERATION_FAILED', { cause }));
      }
    });
  }

  /** Reads several stores in ONE read-only transaction, so the snapshot is consistent. */
  async readStores(names) {
    for (const name of names) {
      this.#assertStore(name);
    }
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = this.#idb.transaction(names, 'readonly');
      } catch (cause) {
        reject(new DatabaseError('Cannot open a read transaction', 'TRANSACTION_FAILED', { cause }));
        return;
      }
      const result = {};
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(new DatabaseError('Read was aborted', 'ABORTED', { cause: transaction.error }));
      for (const name of names) {
        const request = transaction.objectStore(name).getAll();
        request.onsuccess = () => {
          result[name] = request.result;
        };
      }
    });
  }

  /**
   * Writes records to several stores in ONE transaction: every change commits or none does.
   * mode 'merge' upserts by id; mode 'replace' clears each listed store first.
   * Stores not listed in `data` are never touched.
   * @returns {Promise<{ stores: number, records: number }>}
   */
  async writeStores(data, { mode = 'merge' } = {}) {
    if (mode !== 'merge' && mode !== 'replace') {
      throw new DatabaseError(`Unknown write mode: ${mode}`, 'INVALID_MODE');
    }
    const names = Object.keys(data);
    let total = 0;
    for (const name of names) {
      this.#assertStore(name);
      if (!Array.isArray(data[name])) {
        throw new DatabaseError(`Records for "${name}" must be an array`, 'INVALID_RECORD');
      }
      for (const record of data[name]) {
        this.#assertRecord(record);
        total += 1;
      }
    }
    if (names.length === 0) {
      return { stores: 0, records: 0 };
    }
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = this.#idb.transaction(names, 'readwrite');
      } catch (cause) {
        reject(new DatabaseError('Cannot open a write transaction', 'TRANSACTION_FAILED', { cause }));
        return;
      }
      transaction.oncomplete = () => resolve({ stores: names.length, records: total });
      transaction.onabort = () =>
        reject(new DatabaseError('Write was aborted; no data was changed', 'ABORTED', { cause: transaction.error }));
      try {
        for (const name of names) {
          const store = transaction.objectStore(name);
          if (mode === 'replace') store.clear();
          for (const record of data[name]) {
            store.put(record);
          }
        }
      } catch (cause) {
        try {
          transaction.abort();
        } catch {
          // transaction already finished
        }
        reject(new DatabaseError(`Write failed: ${cause.message}`, 'OPERATION_FAILED', { cause }));
      }
    });
  }

  /**
   * Puts and removes records in several stores in ONE transaction: every change commits or none does.
   * `changes` is { storeName: { put?: record[], remove?: id[] } }. Within a store, puts happen before removes.
   * @returns {Promise<{ put: number, removed: number }>}
   */
  async writeChanges(changes) {
    const names = Object.keys(changes);
    let put = 0;
    let removed = 0;
    for (const name of names) {
      this.#assertStore(name);
      const { put: toPut = [], remove: toRemove = [] } = changes[name] ?? {};
      if (!Array.isArray(toPut) || !Array.isArray(toRemove)) throw new DatabaseError(`Changes for "${name}" must be arrays`, 'INVALID_RECORD');
      for (const record of toPut) this.#assertRecord(record);
      for (const id of toRemove) this.#assertId(id);
      put += toPut.length;
      removed += toRemove.length;
    }
    if (names.length === 0) return { put: 0, removed: 0 };
    return new Promise((resolve, reject) => {
      let transaction;
      try {
        transaction = this.#idb.transaction(names, 'readwrite');
      } catch (cause) {
        reject(new DatabaseError('Cannot open a write transaction', 'TRANSACTION_FAILED', { cause }));
        return;
      }
      transaction.oncomplete = () => resolve({ put, removed });
      transaction.onabort = () => reject(new DatabaseError('Write was aborted; no data was changed', 'ABORTED', { cause: transaction.error }));
      try {
        for (const name of names) {
          const store = transaction.objectStore(name);
          for (const record of changes[name].put ?? []) store.put(record);
          for (const id of changes[name].remove ?? []) store.delete(id);
        }
      } catch (cause) {
        try {
          transaction.abort();
        } catch {
          // transaction already finished
        }
        reject(new DatabaseError(`Write failed: ${cause.message}`, 'OPERATION_FAILED', { cause }));
      }
    });
  }

  async get(storeName, id) {
    this.#assertId(id);
    const record = await this.#run(storeName, 'readonly', (store) => store.get(id));
    return record ?? null;
  }

  async getAll(storeName) {
    return this.#run(storeName, 'readonly', (store) => store.getAll());
  }

  async getAllByIndex(storeName, indexName, value) {
    return this.#run(storeName, 'readonly', (store) => store.index(indexName).getAll(value));
  }

  async count(storeName) {
    return this.#run(storeName, 'readonly', (store) => store.count());
  }

  /** Inserts or replaces a record. Resolves with the record key. */
  async put(storeName, record) {
    this.#assertRecord(record);
    return this.#run(storeName, 'readwrite', (store) => store.put(record));
  }

  async remove(storeName, id) {
    this.#assertId(id);
    return this.#run(storeName, 'readwrite', (store) => store.delete(id));
  }

  /** Removes every record in a store. Destructive: callers must confirm with the user first. */
  async clear(storeName) {
    return this.#run(storeName, 'readwrite', (store) => store.clear());
  }
}
