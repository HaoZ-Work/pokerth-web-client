export async function upload(batch) {
  const response = await fetch('/api/hands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(batch),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Object.assign(Error('HTTP ' + response.status), { status: response.status });
  return (await response.json()).added;
}
let pending;
export async function drain(notify = () => {}) {
  if (!pending) pending = flush().finally(() => { pending = null; });
  const n = await pending;
  notify(n);
  return n;
}
async function flush() {
  try {
    const attempted = new Set();
    for (;;) {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith('lab.pending.') && !attempted.has(k));
      if (!keys.length) break;
      for (const key of keys) {
        attempted.add(key);
        const row = localStorage.getItem(key);
        if (!row) continue;
        try {
          await upload([JSON.parse(row)]);
          if (row === localStorage.getItem(key)) localStorage.removeItem(key);
        } catch (e) {
          // A disconnected origin cannot accept the remaining hands either.
          if (e instanceof TypeError || e.name === 'TimeoutError' || e.status >= 500)
            return Object.keys(localStorage).filter((k) => k.startsWith('lab.pending.')).length;
        }
      }
    }
    return Object.keys(localStorage).filter((k) => k.startsWith('lab.pending.')).length;
  } catch {
    return -1;
  }
}
