import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";

/** Chave para pedidos à espera de rede (Presenças / Notas). */
export const PENDING_SYNC_STORAGE_KEY = "pending_sync";

export type PendingSyncEntry = {
  url: string;
  method: string;
  /** JSON serializado do body ou null (ex.: DELETE sem body). */
  body: string | null;
  createdAt: number;
};

let memoryQueue: PendingSyncEntry[] | null = null;
let hydratePromise: Promise<PendingSyncEntry[]> | null = null;

function parseEntries(raw: string | null): PendingSyncEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as PendingSyncEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

function readLocalStorage(): PendingSyncEntry[] {
  try {
    return parseEntries(localStorage.getItem(PENDING_SYNC_STORAGE_KEY));
  } catch {
    return [];
  }
}

function persistEntries(entries: PendingSyncEntry[]): void {
  const raw = JSON.stringify(entries);
  try {
    localStorage.setItem(PENDING_SYNC_STORAGE_KEY, raw);
  } catch {
    /* ignore quota */
  }
  if (Capacitor.isNativePlatform()) {
    void Preferences.set({ key: PENDING_SYNC_STORAGE_KEY, value: raw }).catch(() => undefined);
  }
}

export function loadPendingSync(): PendingSyncEntry[] {
  if (memoryQueue) return memoryQueue;
  return readLocalStorage();
}

/**
 * No nativo a UI hidratava Preferences e o flush lia só localStorage.
 * Depois desta carga, memória + ambos os discos ficam alinhados.
 */
export async function loadPendingSyncAsync(): Promise<PendingSyncEntry[]> {
  if (memoryQueue) return memoryQueue;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const { value } = await Preferences.get({ key: PENDING_SYNC_STORAGE_KEY });
        const fromPref = parseEntries(value);
        const fromLs = readLocalStorage();
        const chosen = fromPref.length > 0 ? fromPref : fromLs;
        memoryQueue = chosen;
        persistEntries(chosen);
        return chosen;
      } catch {
        const fromLs = readLocalStorage();
        memoryQueue = fromLs;
        return fromLs;
      }
    }
    const fromLs = readLocalStorage();
    memoryQueue = fromLs;
    return fromLs;
  })();

  try {
    return await hydratePromise;
  } finally {
    hydratePromise = null;
  }
}

export function savePendingSync(entries: PendingSyncEntry[]): void {
  const next = [...entries].sort((a, b) => a.createdAt - b.createdAt);
  memoryQueue = next;
  persistEntries(next);
}

/** Só para testes: esquece a cache em memória. */
export function resetPendingSyncCacheForTests(): void {
  memoryQueue = null;
  hydratePromise = null;
}
