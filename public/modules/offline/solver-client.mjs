// Page side of the solver worker. Every question gets an answer: the solved
// probabilities, or null when the worker is missing, broken or too slow.
const patience = 5000;
let worker = null, serial = 0;
const waiting = new Map();

function settle(id, plan) {
  const entry = waiting.get(id);
  if (!entry) return;
  waiting.delete(id);
  clearTimeout(entry.timer);
  entry.resolve(plan);
}
function drop() {
  worker?.terminate();
  worker = null;
  for (const id of [...waiting.keys()]) settle(id, null);
}
function start() {
  if (worker || typeof Worker === 'undefined') return worker;
  worker = new Worker(new URL('./solver-worker.mjs', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => settle(data.id, data.plan);
  worker.onerror = drop;
  return worker;
}
export function askSolver(job) {
  return new Promise((resolve) => {
    const id = ++serial;
    try {
      if (!start()) return resolve(null);
      waiting.set(id, { resolve, timer: setTimeout(drop, patience) });
      worker.postMessage({ id, job });
    } catch {
      waiting.has(id) ? settle(id, null) : resolve(null);
    }
  });
}
// Load the worker before the first question.
export const warmSolver = () => askSolver(null);
