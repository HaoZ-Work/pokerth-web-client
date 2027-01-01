// Runs the solver away from the page so the table stays responsive.
import { answer } from './pro.mjs';
import { pheStrength } from './bots.mjs';

self.onmessage = ({ data: { id, job } }) => {
  let plan = null;
  try { if (job) plan = answer(job, pheStrength); } catch (e) { console.warn('Solver failed', e.message); }
  self.postMessage({ id, plan });
};
