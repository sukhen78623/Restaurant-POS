// Local database wrapper.
// The app talks to the database only through `db.tx(storeNames, mode, fn)`.
// Everything done inside one `tx` call is saved together or not at all.
//
// Two versions exist: the real browser database (IndexedDB) and an in-memory copy used by tests.

export const DB_NAME = 'restaurant-pos';
export const DB_VERSION = 6;

export const SCHEMA = {
  settings: { keyPath: 'id', indexes: [] },
  categories: { keyPath: 'id', indexes: [] },
  menu_items: { keyPath: 'id', indexes: [{ name: 'categoryId', keyPath: 'categoryId', unique: false }] },
  orders: {
    keyPath: 'id',
    indexes: [
      { name: 'orderNo', keyPath: 'orderNo', unique: true },
      { name: 'requestKey', keyPath: 'requestKey', unique: true },
      { name: 'createdAt', keyPath: 'createdAt', unique: false },
    ],
  },
  order_items: { keyPath: 'id', indexes: [{ name: 'orderId', keyPath: 'orderId', unique: false }] },
  counters: { keyPath: 'id', indexes: [] },
  areas: { keyPath: 'id', indexes: [] },
  sections: { keyPath: 'id', indexes: [] },
  printers: { keyPath: 'id', indexes: [] },
  security: { keyPath: 'id', indexes: [] },
  audit_log: { keyPath: 'id', indexes: [{ name: 'createdAt', keyPath: 'createdAt', unique: false }] },
  reprints: { keyPath: 'id', indexes: [{ name: 'docId', keyPath: 'docId', unique: false }] },
  bills: {
    keyPath: 'id',
    indexes: [
      { name: 'orderId', keyPath: 'orderId', unique: false },
      { name: 'billNo', keyPath: 'billNo', unique: false },
    ],
  },
  bill_items: { keyPath: 'id', indexes: [{ name: 'billId', keyPath: 'billId', unique: false }] },
  payments: {
    keyPath: 'id',
    indexes: [
      { name: 'billId', keyPath: 'billId', unique: false },
      { name: 'orderId', keyPath: 'orderId', unique: false },
      { name: 'requestKey', keyPath: 'requestKey', unique: false },
    ],
  },
  refunds: {
    keyPath: 'id',
    indexes: [
      { name: 'billId', keyPath: 'billId', unique: false },
      { name: 'orderId', keyPath: 'orderId', unique: false },
    ],
  },
  kots: {
    keyPath: 'id',
    indexes: [
      { name: 'orderId', keyPath: 'orderId', unique: false },
      { name: 'sendKey', keyPath: 'sendKey', unique: false },
    ],
  },
  kot_items: { keyPath: 'id', indexes: [{ name: 'kotId', keyPath: 'kotId', unique: false }] },
  tables: { keyPath: 'id', indexes: [{ name: 'areaId', keyPath: 'areaId', unique: false }] },
};

// ---------- Real browser database ----------

function request(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function wrapStore(os) {
  return {
    get: (id) => request(os.get(id)),
    getAll: () => request(os.getAll()),
    put: (obj) => request(os.put(obj)).then(() => obj),
    delete: (id) => request(os.delete(id)),
    getAllByIndex: (index, key) => request(os.index(index).getAll(key)),
    getByIndex: (index, key) => request(os.index(index).get(key)),
  };
}

function wrapIndexedDb(idb) {
  idb.onversionchange = () => idb.close();
  return {
    tx(storeNames, mode, fn) {
      return new Promise((resolve, reject) => {
        let result;
        let failure = null;
        const t = idb.transaction(storeNames, mode);
        const stores = {};
        for (const n of storeNames) stores[n] = wrapStore(t.objectStore(n));
        t.oncomplete = () => resolve(result);
        t.onabort = () => reject(failure || t.error || new Error('The save was cancelled.'));
        t.onerror = () => {
          failure = failure || t.error;
        };
        Promise.resolve()
          .then(() => fn(stores))
          .then((r) => {
            result = r;
          })
          .catch((e) => {
            failure = e;
            try {
              t.abort();
            } catch (_) {
              /* already finished */
            }
          });
      });
    },
  };
}

export function openIndexedDb(name = DB_NAME) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser cannot save data on the device.'));
      return;
    }
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      const t = req.transaction;
      for (const [storeName, def] of Object.entries(SCHEMA)) {
        const os = idb.objectStoreNames.contains(storeName)
          ? t.objectStore(storeName)
          : idb.createObjectStore(storeName, { keyPath: def.keyPath });
        for (const ix of def.indexes) {
          if (!os.indexNames.contains(ix.name)) os.createIndex(ix.name, ix.keyPath, { unique: ix.unique });
        }
      }
    };
    req.onsuccess = () => resolve(wrapIndexedDb(req.result));
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Please close other tabs of this app and try again.'));
  });
}

// ---------- In-memory copy for tests ----------

export function createMemoryDb(schema = SCHEMA) {
  const data = {};
  for (const n of Object.keys(schema)) data[n] = new Map();
  let queue = Promise.resolve();

  function memStore(name, working) {
    const def = schema[name];
    const copy = (v) => (v === undefined ? v : structuredClone(v));
    return {
      get: async (id) => copy(working.get(id)),
      getAll: async () => [...working.values()].map(copy),
      put: async (obj) => {
        for (const ix of def.indexes) {
          if (!ix.unique) continue;
          const v = obj[ix.keyPath];
          if (v === undefined || v === null) continue;
          for (const other of working.values()) {
            if (other[def.keyPath] !== obj[def.keyPath] && other[ix.keyPath] === v) {
              const e = new Error(`Duplicate value for ${ix.name}`);
              e.name = 'ConstraintError';
              throw e;
            }
          }
        }
        working.set(obj[def.keyPath], copy(obj));
        return obj;
      },
      delete: async (id) => {
        working.delete(id);
      },
      getAllByIndex: async (index, key) => {
        const ix = def.indexes.find((i) => i.name === index);
        return [...working.values()].filter((r) => r[ix.keyPath] === key).map(copy);
      },
      getByIndex: async (index, key) => {
        const ix = def.indexes.find((i) => i.name === index);
        return copy([...working.values()].find((r) => r[ix.keyPath] === key));
      },
    };
  }

  return {
    tx(storeNames, mode, fn) {
      const run = async () => {
        const working = {};
        const stores = {};
        for (const n of storeNames) {
          working[n] = new Map([...data[n]].map(([k, v]) => [k, structuredClone(v)]));
          stores[n] = memStore(n, working[n]);
        }
        const result = await fn(stores);
        if (mode === 'readwrite') for (const n of storeNames) data[n] = working[n];
        return result;
      };
      const p = queue.then(run);
      queue = p.catch(() => {});
      return p;
    },
  };
}
