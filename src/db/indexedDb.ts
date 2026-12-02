import { createEmptyDiary } from '@shared/ledger';
import { createSampleDiary } from '@shared/sampleData';
import { DiaryStateSchema, type DiaryState } from '@shared/schemas';

const DB_NAMES: Record<'personal' | 'sample', string> = {
  personal: 'mehnat_personal_db_v1',
  sample: 'mehnat_sample_db_v1',
};

const STORE_NAME = 'diary_state';
const RECORD_KEY = 'current';

const dbQueues: Record<'personal' | 'sample', Promise<unknown>> = {
  personal: Promise.resolve(),
  sample: Promise.resolve(),
};

function enqueueDbOp<T>(mode: 'personal' | 'sample', op: () => Promise<T>): Promise<T> {
  const next = dbQueues[mode].then(op, op);
  dbQueues[mode] = next.catch(() => {});
  return next;
}

function openDiaryDb(mode: 'personal' | 'sample'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAMES[mode], 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function writeDiaryRecord(diary: DiaryState): Promise<void> {
  const validated = DiaryStateSchema.parse(diary);
  const db = await openDiaryDb(validated.mode);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(validated, RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
  });
  db.close();
}

export function loadDiary(mode: 'personal' | 'sample'): Promise<DiaryState> {
  return enqueueDbOp(mode, async () => {
    try {
      const db = await openDiaryDb(mode);
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(RECORD_KEY);
        getReq.onsuccess = () => resolve(getReq.result);
        getReq.onerror = () => reject(getReq.error);
      });
      db.close();

      if (raw) {
        const parsed = DiaryStateSchema.safeParse(raw);
        if (parsed.success && parsed.data.mode === mode) {
          return parsed.data;
        }
      }
    } catch {
      // Fall back to fresh diary if IndexedDB is unavailable or corrupt
    }

    const initial = mode === 'sample' ? createSampleDiary() : createEmptyDiary('personal');
    try {
      await writeDiaryRecord(initial);
    } catch {
      // ignore in restricted environments
    }
    return initial;
  });
}

export function saveDiary(diary: DiaryState): Promise<void> {
  return enqueueDbOp(diary.mode, () => writeDiaryRecord(diary));
}

export function resetDiary(mode: 'personal' | 'sample'): Promise<DiaryState> {
  return enqueueDbOp(mode, async () => {
    const fresh = mode === 'sample' ? createSampleDiary() : createEmptyDiary('personal');
    await writeDiaryRecord(fresh);
    return fresh;
  });
}

export function validateImportedDiaryJson(jsonText: string): DiaryState {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file.');
  }

  const parsed = DiaryStateSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Invalid diary record at ${issue?.path.join('.') || 'root'}: ${issue?.message || 'validation failed'}`,
    );
  }

  // Imported personal backup always restores into personal mode to keep sample data isolated.
  return {
    ...parsed.data,
    mode: 'personal',
  };
}
