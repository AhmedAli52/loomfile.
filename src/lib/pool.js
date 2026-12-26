/** A small pool of workers. `cancelAll` stops running work at once by ending the workers. */
export function createPool(spawn, size) {
  let workers = [], queue = [], nextId = 0;

  function idle() {
    const free = workers.find((w) => !w.task);
    if (free || workers.length >= size) return free;
    const slot = { worker: spawn(), task: null };
    slot.worker.onmessage = ({ data }) => {
      const { task } = slot;
      if (!task || data.id !== task.id) return;
      slot.task = null;
      if (data.error) task.reject(new Error(data.error)); else task.resolve(data.result);
      pump();
    };
    slot.worker.onerror = (e) => {
      slot.task?.reject(new Error(e.message || 'The background worker stopped.'));
      slot.worker.terminate();
      workers = workers.filter((w) => w !== slot);
      pump();
    };
    workers.push(slot);
    return slot;
  }

  function pump() {
    let slot;
    while (queue.length && (slot = idle())) {
      slot.task = queue.shift();
      const { id, job, args, transfer } = slot.task;
      slot.worker.postMessage({ id, job, args }, transfer);
    }
  }

  return {
    size,
    run(job, args, transfer = []) {
      return new Promise((resolve, reject) => {
        queue.push({ id: ++nextId, job, args, transfer, resolve, reject });
        pump();
      });
    },
    cancelAll() {
      const stopped = [...queue, ...workers.map((w) => w.task).filter(Boolean)];
      workers.forEach((w) => w.worker.terminate());
      workers = []; queue = [];
      stopped.forEach((t) => t.reject(new Error('Cancelled.')));
    },
  };
}
