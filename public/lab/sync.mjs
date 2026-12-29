export async function upload(batch) {
  const response = await fetch('/api/hands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(batch),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return (await response.json()).added;
}
let busy = false;
export async function drain(notify) {
  if (busy) return;
  busy = true;
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith('lab.pending.'));
    for (const key of keys) {
      const row = localStorage.getItem(key);
      if (!row) continue;
      try {
        await upload([JSON.parse(row)]);
        if (row === localStorage.getItem(key)) localStorage.removeItem(key);
      } catch {
        /* queued for retry */
      }
    }
    const n = Object.keys(localStorage).filter((k) => k.startsWith('lab.pending.')).length;
    notify(n);
  } catch {
    notify(-1);
  } finally {
    busy = false;
  }
}
