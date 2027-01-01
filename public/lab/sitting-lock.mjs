import { requestKey } from './bankroll-api.mjs';

// Web Locks need a secure context. Use an atomic, expiring IndexedDB lease on
// private HTTP origins, with a heartbeat well within background timer limits.
async function lease(id) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('poker-lab-sitting-locks', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('leases');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const owner = requestKey();
  const marker = (token) => 'lab.sitting-released.' + id + '.' + token;
  const update = (release = false) => new Promise((resolve, reject) => {
    const tx = db.transaction('leases', 'readwrite');
    const store = tx.objectStore('leases');
    const read = store.get(id);
    let ok = false, obsolete;
    read.onsuccess = () => {
      const row = read.result;
      if (row?.owner === owner && release) store.delete(id);
      if (release) return;
      if (row && row.owner !== owner) {
        obsolete = marker(row.owner);
        if (row.until > Date.now() && !localStorage.getItem(obsolete)) return;
      }
      ok = true;
      store.put({ owner, until: Date.now() + 180000 }, id);
    };
    tx.oncomplete = () => {
      if (ok && obsolete) localStorage.removeItem(obsolete);
      if (release) localStorage.removeItem(marker(owner));
      resolve(ok);
    };
    tx.onabort = () => reject(tx.error);
  });
  if (!await update()) {
    db.close();
    return null;
  }
  const timer = setInterval(() => {
    update().then((ok) => { if (!ok) location.reload(); }).catch(() => {});
  }, 30000);
  return () => {
    clearInterval(timer);
    // The browser may cancel asynchronous IndexedDB work on navigation.
    localStorage.setItem(marker(owner), '1');
    update(true).catch(() => {}).finally(() => db.close());
  };
}

export async function holdSitting(id, open, onBusy) {
  const pageHidden = new Promise((resolve) => window.addEventListener('pagehide', resolve, { once: true }));
  if (navigator.locks) {
    return navigator.locks.request('poker-lab-sitting-' + id, { ifAvailable: true }, async (lock) => {
      if (!lock) return onBusy();
      if (await open()) await pageHidden;
    });
  }
  const release = await lease(id);
  if (!release) return onBusy();
  window.addEventListener('pagehide', release, { once: true });
  if (!await open()) {
    window.removeEventListener('pagehide', release);
    release();
  }
}
