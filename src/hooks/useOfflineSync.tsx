import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { onlineManager } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { Network } from "@capacitor/network";
import { supabase } from "@/integrations/supabase/client";
import { queryClient } from "@/lib/queryClient";
import {
  loadPendingSync,
  loadPendingSyncAsync,
  savePendingSync,
  type PendingSyncEntry,
} from "@/lib/pendingSyncStorage";
import { dropUnsyncablePendingEntries } from "@/lib/offlineSyncQueue";

const OFFLINE_SYNC_MODE_KEY = "edukamba_offline_sync_mode";

/** Disparado quando pelo menos um pedido pendente foi sincronizado com sucesso. */
export const OFFLINE_SYNC_FLUSH_EVENT = "edukamba-offline-sync-flushed";

export type OfflineSyncMode = "auto" | "manual";

/** Resultado de `syncNow()` / flush da fila offline. */
export type OfflineFlushResult = {
  successCount: number;
  remainingPending: number;
  blocked?: "no_network" | "no_session" | "server_or_network";
  /** Último código HTTP quando `blocked === "server_or_network"`. */
  httpStatus?: number;
};

type OfflineSyncContextValue = {
  /** Ligado: rede disponível (Capacitor Network na app nativa; navigator na web). */
  isOnline: boolean;
  /** WebView/network percebidos como suficientes para tentar REST. */
  networkAvailableForSync: boolean;
  pendingCount: number;
  syncing: boolean;
  /** `auto`: fila despacha ao voltar rede · `manual`: apenas em «Sincronizar». */
  syncMode: OfflineSyncMode;
  setSyncMode: (mode: OfflineSyncMode) => void;
  /** Força processamento da fila (manual ou reforço). Devolve contagens úteis para feedback UI. */
  syncNow: () => Promise<OfflineFlushResult>;
  /** Enfileira um pedido REST PostgREST (URL completa, método, body JSON ou null). */
  enqueuePendingSync: (entry: Pick<PendingSyncEntry, "url" | "method" | "body">) => void;
  /** Substitui ou reescreve a fila (ex.: fundir alterações offline no POST ainda não enviado). */
  replacePendingSync: (
    next: PendingSyncEntry[] | ((current: PendingSyncEntry[]) => PendingSyncEntry[]),
  ) => void;
};

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

/** Tabelas com índice único típico e POST idempotentes na reconciliação de fila (evitar 409 ao re-enviar INSERT). */
const POST_UPSERT_REST_TABLES = new Set(["attendance", "grades"]);

function postgrestBaseTableFromUrl(rawUrl: string): string | null {
  try {
    const pathname = new URL(rawUrl).pathname.replace(/\/+$/, "");
    const m = /^\/rest\/v1\/([^/?]+)$/i.exec(pathname);
    return m?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/** PostgREST: `resolution=merge-duplicates` em INSERT único (objeto `{}`) faz upsert; em **array** `[...]` o Supabase pode responder 400 — não usar aqui (confiança em 409 + descarte ou retry sem merge). */
function postgrestPreferHeader(method: string, url: string, body: string | null, opts?: { noMergeDuplicates: boolean }): string {
  if (method === "DELETE") return "return=minimal";
  if (method === "POST") {
    const t = postgrestBaseTableFromUrl(url);
    if (!opts?.noMergeDuplicates && t && POST_UPSERT_REST_TABLES.has(t)) {
      const looksLikeBulkArray = !!(body && /^\s*\[/.test(body));
      if (!looksLikeBulkArray) return "return=minimal,resolution=merge-duplicates";
    }
  }
  return "return=minimal";
}

/** Combina estado explícito com `navigator.onLine` do WebView (em Android o plugin Capacitor por vezes fica atrás ou não dispara). */
function navigatorReportsOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine;
}

async function refreshAuthForSync(): Promise<void> {
  try {
    const { error } = await supabase.auth.refreshSession();
    if (error) await supabase.auth.getSession();
  } catch {
    await supabase.auth.getSession();
  }
}

type RunFlushOnceResult = {
  succeeded: number;
  stopReason?: "no_session" | "failed";
  failedHttpStatus?: number;
};

/** Processa pedidos FIFO: remove da fila após OK; em HTTP 409 (recurso já existe) também remove este pedido e segue para o seguinte; 401 re-tenta sessão uma vez. */
async function runFlushOnce(): Promise<RunFlushOnceResult> {
  await loadPendingSyncAsync();
  const sanitized = dropUnsyncablePendingEntries(loadPendingSync());
  if (sanitized.length !== loadPendingSync().length) {
    savePendingSync(sanitized);
  }
  if (loadPendingSync().length === 0) return { succeeded: 0 };

  await refreshAuthForSync();

  let succeeded = 0;

  const loadAccessToken = async (): Promise<string | null> => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  };

  let accessToken = await loadAccessToken();
  if (!accessToken) {
    const { data } = await supabase.auth.refreshSession();
    accessToken = data.session?.access_token ?? null;
  }
  if (!accessToken) {
    return { succeeded: 0, stopReason: "no_session" };
  }

  const apikey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

  /**
   * Cada ciclo trabalha apenas a primeira entrada (ordem garantida pela fila ordenada por `createdAt`).
   */
  popHead: while (true) {
    const queue = loadPendingSync();
    if (queue.length === 0) break;

    const entry = queue[0];
    let retriedAuth = false;

    let retried400PlainPost = false;

    for (;;) {
      const prefer = postgrestPreferHeader(entry.method, entry.url, entry.body, {
        noMergeDuplicates: retried400PlainPost,
      });
      const prefersMergeDup = entry.method === "POST" && !retried400PlainPost && prefer.includes("merge-duplicates");

      const headers: Record<string, string> = {
        apikey,
        Authorization: `Bearer ${accessToken}`,
        Prefer: prefer,
      };
      if (entry.method !== "DELETE") {
        headers["Content-Type"] = "application/json";
      }

      try {
        const res = await fetch(entry.url, {
          method: entry.method,
          headers,
          body: entry.method === "DELETE" ? undefined : entry.body ?? undefined,
        });

        /** Registo já presente na base (duplicado) — tirar este pedido da fila e continuar sem falhar todo o flush. */
        if (res.status === 409) {
          savePendingSync(queue.slice(1));
          succeeded++;
          continue popHead;
        }

        if (res.ok) {
          savePendingSync(queue.slice(1));
          succeeded++;
          continue popHead;
        }

        /** 400 pode vir de Prefer merge-duplicates incompatível (versão PostgREST / payload). Repetimos uma vez sem merge. */
        if (res.status === 400 && entry.method === "POST" && prefersMergeDup && !retried400PlainPost) {
          retried400PlainPost = true;
          continue;
        }

        if ((res.status === 401 || res.status === 403) && !retriedAuth) {
          retriedAuth = true;
          await supabase.auth.refreshSession();
          const next = await loadAccessToken();
          if (next) {
            accessToken = next;
            continue;
          }
        }

        savePendingSync(queue);
        return { succeeded, stopReason: "failed", failedHttpStatus: res.status };
      } catch {
        savePendingSync(queue);
        return { succeeded, stopReason: "failed" };
      }
    }
  }

  return { succeeded };
}

export function OfflineSyncProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const [syncMode, setSyncModeState] = useState<OfflineSyncMode>(() => {
    if (typeof localStorage === "undefined") return "auto";
    const v = localStorage.getItem(OFFLINE_SYNC_MODE_KEY);
    return v === "manual" ? "manual" : "auto";
  });

  const [pending, setPending] = useState<PendingSyncEntry[]>(() => loadPendingSync());
  const [syncing, setSyncing] = useState(false);
  /** Uma só sincronização de cada vez — chamadas paralelas esperam pela mesma Promise. */
  const flushInFlightRef = useRef<Promise<OfflineFlushResult> | null>(null);

  /** Última vez que um flush automático iniciou — evita tempestades em visibility + rede. */
  const lastFlushStartRef = useRef(0);
  /** Serializa leituras/escritas da fila após hidratar Preferences/localStorage. */
  const queueWriteRef = useRef(Promise.resolve());

  const withQueueWrite = useCallback((fn: () => void) => {
    const run = queueWriteRef.current.then(async () => {
      await loadPendingSyncAsync();
      fn();
    });
    queueWriteRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadPendingSyncAsync().then((entries) => {
      if (!cancelled) setPending(entries);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshPendingFromStorage = useCallback(() => {
    void loadPendingSyncAsync().then(setPending);
  }, []);

  /** Estado explícito (Capacitor) OU `navigator.onLine` do WebView (Android pode divergir do plugin). */
  const syncWouldAllowAttempts = () => isOnlineRef.current || navigatorReportsOnline();

  /** Várias tentativas enquanto a fila diminui (ex.: primeiro POST liberta o seguinte PATCH). Um único evento + invalidate no fim. */
  const flushPending = useCallback(async (): Promise<OfflineFlushResult> => {
    if (flushInFlightRef.current !== null) {
      return flushInFlightRef.current;
    }

    const execute = async (): Promise<OfflineFlushResult> => {
      await queueWriteRef.current;
      await loadPendingSyncAsync();
      const sanitized = dropUnsyncablePendingEntries(loadPendingSync());
      if (sanitized.length !== loadPendingSync().length) {
        savePendingSync(sanitized);
        setPending(sanitized);
      }
      const initialRemaining = loadPendingSync().length;
      if (initialRemaining === 0) {
        return { successCount: 0, remainingPending: 0 };
      }

      if (!syncWouldAllowAttempts()) {
        return {
          successCount: 0,
          remainingPending: initialRemaining,
          blocked: "no_network",
        };
      }

      if (
        Capacitor.isNativePlatform() &&
        navigatorReportsOnline() &&
        !isOnlineRef.current
      ) {
        try {
          const s = await Network.getStatus();
          if (s.connected) {
            isOnlineRef.current = true;
            setIsOnline(true);
          }
        } catch {
          isOnlineRef.current = true;
          setIsOnline(true);
        }
      } else if (navigatorReportsOnline() && !isOnlineRef.current) {
        isOnlineRef.current = true;
        setIsOnline(true);
      }

      if (!syncWouldAllowAttempts()) {
        return {
          successCount: 0,
          remainingPending: loadPendingSync().length,
          blocked: "no_network",
        };
      }

      setSyncing(true);
      let totalSucceeded = 0;
      let blocked: OfflineFlushResult["blocked"];
      let httpStatus: number | undefined;
      try {
        while (syncWouldAllowAttempts() && loadPendingSync().length > 0) {
          const batch = await runFlushOnce();
          totalSucceeded += batch.succeeded;
          refreshPendingFromStorage();
          if (batch.stopReason) {
            if (batch.stopReason === "no_session") blocked = "no_session";
            else if (batch.stopReason === "failed") blocked = "server_or_network";
            httpStatus = batch.failedHttpStatus;
            break;
          }
        }
        refreshPendingFromStorage();
        if (totalSucceeded > 0) {
          window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_FLUSH_EVENT));
          onlineManager.setOnline(true);
          await queryClient.invalidateQueries();
          toast.success("Sucesso", {
            description: "As alterações em fila foram enviadas para o servidor.",
          });
        }
      } finally {
        setSyncing(false);
      }

      const remainingPending = loadPendingSync().length;
      return {
        successCount: totalSucceeded,
        remainingPending,
        blocked,
        httpStatus,
      };
    };

    const promise = execute().finally(() => {
      if (flushInFlightRef.current === promise) {
        flushInFlightRef.current = null;
      }
    });
    flushInFlightRef.current = promise;
    return promise;
  }, [refreshPendingFromStorage]);

  /** Rede: Capacitor + sempre eventos `online`/`offline` do WebView (crítico no Android nativo). */
  useEffect(() => {
    const up = () => {
      isOnlineRef.current = true;
      setIsOnline(true);
      onlineManager.setOnline(true);
    };
    const down = () => {
      isOnlineRef.current = false;
      setIsOnline(false);
      onlineManager.setOnline(false);
    };

    window.addEventListener("online", up);
    window.addEventListener("offline", down);

    let removed = false;
    let capRemove: { remove: () => Promise<void> } | undefined;

    if (Capacitor.isNativePlatform()) {
      void Network.getStatus().then((s) => {
        if (!removed) {
          const ok = s.connected || navigatorReportsOnline();
          isOnlineRef.current = ok;
          setIsOnline(ok);
          onlineManager.setOnline(ok);
        }
      });

      void Network.addListener("networkStatusChange", (status) => {
        const ok = status.connected || navigatorReportsOnline();
        isOnlineRef.current = ok;
        setIsOnline(ok);
        onlineManager.setOnline(ok);
      }).then((handle) => {
        capRemove = handle;
      });
    }

    return () => {
      removed = true;
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      void capRemove?.remove();
    };
  }, []);

  const flushPendingRef = useRef(flushPending);
  flushPendingRef.current = flushPending;

  const setSyncMode = useCallback((mode: OfflineSyncMode) => {
    try {
      localStorage.setItem(OFFLINE_SYNC_MODE_KEY, mode);
    } catch {
      /* quota / private mode */
    }
    setSyncModeState(mode);
    if (mode === "auto") {
      queueMicrotask(() => void flushPendingRef.current());
    }
  }, []);

  const syncNow = useCallback(() => flushPending(), [flushPending]);

  useEffect(() => {
    if (syncMode !== "auto") return;
    if (!syncWouldAllowAttempts()) return;
    void flushPending();
  }, [isOnline, flushPending, syncMode]);

  /** Ao voltar ao primeiro plano, re-checa rede (nativo) e tenta sincronizar se houver pendências. */
  useEffect(() => {
    const tryFlushOnForeground = async () => {
      if (syncMode !== "auto") return;
      if (document.visibilityState !== "visible") return;
      await loadPendingSyncAsync();
      if (loadPendingSync().length === 0) return;
      const now = Date.now();
      if (now - lastFlushStartRef.current < 800) return;
      lastFlushStartRef.current = now;

      let connected = isOnlineRef.current;
      if (Capacitor.isNativePlatform()) {
        try {
          const status = await Network.getStatus();
          connected = status.connected || navigatorReportsOnline();
          isOnlineRef.current = connected;
          setIsOnline(connected);
        } catch {
          if (navigatorReportsOnline()) {
            isOnlineRef.current = true;
            setIsOnline(true);
            connected = true;
          }
        }
      }

      const allowFlush = connected || navigatorReportsOnline();
      if (!allowFlush) return;
      onlineManager.setOnline(allowFlush);
      await flushPendingRef.current();
    };

    document.addEventListener("visibilitychange", tryFlushOnForeground);
    void tryFlushOnForeground();
    return () => document.removeEventListener("visibilitychange", tryFlushOnForeground);
  }, [syncMode]);

  /** TanStack só refaz pedidos quando `onlineManager` está alinhado (offlineFirst). */
  useEffect(() => {
    onlineManager.setOnline(isOnline || navigatorReportsOnline());
  }, [isOnline]);

  /** Arranque com fila em disco: tenta libertar assim que há rede (timing do WebView/session). */
  useEffect(() => {
    if (syncMode !== "auto") return undefined;
    const id = window.setTimeout(() => {
      void loadPendingSyncAsync().then((entries) => {
        if (entries.length === 0) return;
        void flushPendingRef.current?.();
      });
    }, 900);
    return () => window.clearTimeout(id);
  }, [syncMode]);

  const enqueuePendingSync = useCallback(
    (entry: Pick<PendingSyncEntry, "url" | "method" | "body">) => {
      void withQueueWrite(() => {
        const next = [...loadPendingSync(), { ...entry, createdAt: Date.now() }].sort(
          (a, b) => a.createdAt - b.createdAt,
        );
        savePendingSync(next);
        setPending(next);
      }).then(() => {
        if (
          syncMode === "auto" &&
          (isOnlineRef.current || navigatorReportsOnline())
        ) {
          void flushPending();
        }
      });
    },
    [flushPending, syncMode, withQueueWrite],
  );

  const replacePendingSync = useCallback(
    (nextOrUpdater: PendingSyncEntry[] | ((current: PendingSyncEntry[]) => PendingSyncEntry[])) => {
      void withQueueWrite(() => {
        const current = loadPendingSync();
        const resolved = typeof nextOrUpdater === "function" ? nextOrUpdater(current) : nextOrUpdater;
        const next = dropUnsyncablePendingEntries(resolved).sort((a, b) => a.createdAt - b.createdAt);
        savePendingSync(next);
        setPending(next);
      }).then(() => {
        if (
          syncMode === "auto" &&
          loadPendingSync().length > 0 &&
          (isOnlineRef.current || navigatorReportsOnline())
        ) {
          void flushPending();
        }
      });
    },
    [flushPending, syncMode, withQueueWrite],
  );

  const value = useMemo(
    () => ({
      isOnline,
      networkAvailableForSync: isOnline || navigatorReportsOnline(),
      pendingCount: pending.length,
      syncing,
      syncMode,
      setSyncMode,
      syncNow,
      enqueuePendingSync,
      replacePendingSync,
    }),
    [
      isOnline,
      pending.length,
      syncing,
      syncMode,
      setSyncMode,
      syncNow,
      enqueuePendingSync,
      replacePendingSync,
    ],
  );

  return <OfflineSyncContext.Provider value={value}>{children}</OfflineSyncContext.Provider>;
}

export function useOfflineSync(): OfflineSyncContextValue {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) {
    throw new Error("useOfflineSync must be used within OfflineSyncProvider");
  }
  return ctx;
}
