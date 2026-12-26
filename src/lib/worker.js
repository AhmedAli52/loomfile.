import { jobs } from './core.js';

self.onmessage = async ({ data: { id, job, args } }) => {
  try {
    self.postMessage({ id, result: await jobs[job](args) });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
