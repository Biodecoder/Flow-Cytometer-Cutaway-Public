import { useCallback, useEffect, useRef, useState } from 'react';
import type { Command, Drop, LabEvent, Snapshot } from './engine';

type Update = { type: 'snapshot'; snapshot: Snapshot; updates: LabEvent[]; reset: boolean };
export function useLab() {
  const worker = useRef<Worker | null>(null);
  const store = useRef(new Map<number, LabEvent>());
  const latest = useRef<LabEvent | null>(null);
  const drops = useRef(new Map<number, Drop>());
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const connection = new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' });
    worker.current = connection;
    connection.onmessage = ({ data }: MessageEvent<Update | { type: 'error'; message: string }>) => {
      if (data.type === 'error') {
        setError(data.message);
        return;
      }
      if (data.type !== 'snapshot') return;
      if (data.reset) {
        store.current.clear();
        drops.current.clear();
        latest.current = null;
        setGeneration((x) => x + 1);
      }
      for (const e of data.updates) {
        store.current.set(e.id, e);
        for (const d of [e.droplet, e.addressedDrop]) if (d) drops.current.set(d.id, d);
        if (e.measured && (!latest.current || e.id >= latest.current.id)) latest.current = e;
      }
      setSnapshot(data.snapshot);
    };
    connection.onerror = (e) => setError(e.message || 'Acquisition worker could not start.');
    return () => {
      connection.terminate();
      worker.current = null;
    };
  }, []);
  const send = useCallback((command: Command) => {
    setError('');
    worker.current?.postMessage(command);
  }, []);
  return { snapshot, store, drops, latest, error, clearError: () => setError(''), generation, send };
}
