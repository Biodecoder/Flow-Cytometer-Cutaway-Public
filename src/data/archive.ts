import { validateRun, type RunFile } from './session';
export interface RunSummary {
  id: string;
  savedAt: string;
  sample: string;
  count: number;
  seed: number;
  delayPeriods?: number;
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('cytometer-cutaway-archive', 1);
    req.onupgradeneeded = () => {
      for (const name of ['runs', 'index']) req.result.createObjectStore(name, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function storeRun(run: RunFile): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['runs', 'index'], 'readwrite');
      tx.objectStore('runs').put(run);
      tx.objectStore('index').put({
        id: run.id,
        savedAt: run.savedAt,
        sample: run.snapshot.sample,
        count: run.events.length,
        seed: run.snapshot.seed,
        delayPeriods: run.version >= 3 ? run.snapshot.inlet.delayPeriods : undefined,
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function read<T>(name: string, id?: string): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const store = db.transaction(name).objectStore(name);
      const req = id ? store.get(id) : store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
export async function listRuns() {
  return (await read<RunSummary[]>('index')).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
export async function loadRun(id: string) {
  const run = await read<RunFile | undefined>('runs', id);
  if (!run) throw new Error('The selected run is no longer available.');
  return validateRun(run);
}
