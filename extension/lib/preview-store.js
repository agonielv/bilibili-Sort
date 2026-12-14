// Append one page per transaction. A crash can only lose the in-flight page.
// This cache never contains cookies, session objects or write permissions.
let database;
function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('bfo-preview', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('pages');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  return database;
}
async function run(mode, operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('pages', mode);
    const request = operation(tx.objectStore('pages'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
const range = prefix => IDBKeyRange.bound(prefix, [...prefix, []]);
export function clearPreview(uid) {
  return run('readwrite', store => uid ? store.delete(range([uid])) : store.clear());
}
export function previewPages(uid, folder) {
  const prefix = [uid, folder.id];
  return {
    read: () => run('readonly', store => store.getAll(range(prefix))),
    write: page => run('readwrite', store => store.put(page, [...prefix, page.start])),
    clear: () => run('readwrite', store => store.delete(range(prefix)))
  };
}
