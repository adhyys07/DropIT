// A synchronous in-memory view, hydrated from IndexedDB before page setup.
// Changes are serialized into IndexedDB in the order they were made.
const DB = 'dropit';
const STORE = 'preferences';
let db;
let values = new Map();
let writes = Promise.resolve();

function request(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function finished(t) {
  return new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onabort = t.onerror = () => reject(t.error || new Error('Storage transaction aborted'));
  });
}
export async function initPreferences() {
  if (!globalThis.indexedDB) throw new Error('IndexedDB is unavailable');
  const opening = indexedDB.open(DB, 2);
  opening.onupgradeneeded = () => {
    const d = opening.result;
    for (const name of ['chunks', 'meta', STORE])
      if (!d.objectStoreNames.contains(name)) d.createObjectStore(name);
  };
  db = await request(opening);
  const t = db.transaction(STORE, 'readonly');
  const store = t.objectStore(STORE);
  const [keys, data] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
  values = new Map(keys.map((key, i) => [key, data[i]]));

  // Migrate only DropIT keys, deleting each original only after a committed write.
  let legacy;
  try { legacy = globalThis.localStorage; } catch { return; }
  const keysToMigrate = [];
  for (let i = 0; i < legacy.length; i++) {
    const key = legacy.key(i);
    if (key && key.startsWith('dropit.')) keysToMigrate.push(key);
  }
  for (const key of keysToMigrate) {
    const original = legacy.getItem(key);
    if (!values.has(key)) {
      await persist('put', key, original);
      values.set(key, original);
    }
    if (legacy.getItem(key) === original) legacy.removeItem(key);
  }
}
function persist(method, key, value) {
  const t = db.transaction(STORE, 'readwrite');
  const done = finished(t);
  if (method === 'put') t.objectStore(STORE).put(value, key);
  else t.objectStore(STORE).delete(key);
  return done;
}
function enqueue(method, key, value) {
  writes = writes.catch(() => {}).then(() => persist(method, key, value));
  writes.catch(error => console.error('DropIT storage write failed', error));
  return writes;
}
export const preferences = {
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { value = String(value); values.set(key, value); return enqueue('put', key, value); },
  removeItem(key) { values.delete(key); return enqueue('delete', key); },
};

// Consume shared files atomically so a completed pickup is not repeated.
export async function takeShared() {
  const t = db.transaction(STORE, 'readwrite');
  const done = finished(t);
  const store = t.objectStore(STORE);
  const get = store.get('dropit.shared');
  const value = await request(get);
  store.delete('dropit.shared');
  await done;
  values.delete('dropit.shared');
  return value;
}
