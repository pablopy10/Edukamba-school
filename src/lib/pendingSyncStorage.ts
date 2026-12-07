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

export function loadPendingSync(): PendingSyncEntry[] {
  try {
    return parseEntries(localStorage.getItem(PENDING_SYNC_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** Preferir Preferences no nativo (localStorage do WebView é mais frágil). */
export async function loadPendingSyncAsync(): Promise<PendingSyncEntry[]> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { value } = await Preferences.get({ key: PENDING_SYNC_STORAGE_KEY });
      const fromPref = parseEntries(value);
      if (fromPref.length > 0) return fromPref;
      const fromLs = loadPendingSync();
      if (fromLs.length > 0) {
        await Preferences.set({ key: PENDING_SYNC_STORAGE_KEY, value: JSON.stringify(fromLs) });
        return fromLs;
      }
      return [];
    } catch {
      return loadPendingSync();
    }
  }
  return loadPendingSync();
}

export function savePendingSync(entries: PendingSyncEntry[]): void {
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
