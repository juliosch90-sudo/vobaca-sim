import { useEffect, useRef, useState } from 'react';
import {
  onlineSocket,
  type PublicServerStats,
} from '../services/onlineSocket';

export type ServerStatsStatus = 'loading' | 'waking' | 'ready' | 'unavailable';

export interface UseServerStatsResult {
  stats: PublicServerStats | null;
  status: ServerStatsStatus;
}

const POLL_INTERVAL_MS = 30_000;
const FETCH_TIMEOUT_MS = 10_000;
const COLD_START_HINT_MS = 2_200;

function isValidStatsPayload(data: unknown): data is PublicServerStats {
  if (typeof data !== 'object' || data === null) return false;
  const obj = data as Record<string, unknown>;
  return (
    typeof obj.connectedSockets === 'number' &&
    typeof obj.activeRooms === 'number' &&
    typeof obj.waitingRooms === 'number' &&
    typeof obj.playingRooms === 'number' &&
    typeof obj.playersInRooms === 'number' &&
    typeof obj.updatedAt === 'string'
  );
}

export function useServerStats(enabled = true): UseServerStatsResult {
  const [stats, setStats] = useState<PublicServerStats | null>(null);
  const [status, setStatus] = useState<ServerStatsStatus>('loading');
  const lastFetchedAtRef = useRef<number>(0);
  const hasStatsRef = useRef<boolean>(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let activeAbort: AbortController | null = null;
    let wakingTimer: number | null = null;

    const clearWakingTimer = () => {
      if (wakingTimer !== null) {
        window.clearTimeout(wakingTimer);
        wakingTimer = null;
      }
    };

    const fetchOnce = async () => {
      if (cancelled) return;
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }

      if (activeAbort) {
        activeAbort.abort();
      }
      const controller = new AbortController();
      activeAbort = controller;

      const timeoutId = window.setTimeout(
        () => controller.abort(),
        FETCH_TIMEOUT_MS
      );

      // Gentle cold-start hint if Render takes >2.2s on the first fetch
      clearWakingTimer();
      if (!hasStatsRef.current) {
        wakingTimer = window.setTimeout(() => {
          if (!cancelled && !hasStatsRef.current) {
            setStatus('waking');
          }
        }, COLD_START_HINT_MS);
      }

      try {
        const url = `${onlineSocket.getServerUrl()}/api/stats`;
        const res = await fetch(url, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json: unknown = await res.json();
        if (!cancelled && isValidStatsPayload(json)) {
          hasStatsRef.current = true;
          lastFetchedAtRef.current = Date.now();
          setStats(json);
          setStatus('ready');
        }
      } catch {
        // Silent graceful degradation (no console.error during Render cold start or offline use)
        if (!cancelled && !hasStatsRef.current) {
          setStatus('unavailable');
        }
      } finally {
        window.clearTimeout(timeoutId);
        clearWakingTimer();
        if (activeAbort === controller) {
          activeAbort = null;
        }
      }
    };

    // Subscribe to real-time Socket.IO stats:update when connected in Online mode
    const unsubscribe = onlineSocket.subscribeStats((incoming) => {
      if (cancelled || !isValidStatsPayload(incoming)) return;
      hasStatsRef.current = true;
      lastFetchedAtRef.current = Date.now();
      clearWakingTimer();
      setStats(incoming);
      setStatus('ready');
    });

    // Initial fetch on Lobby mount
    void fetchOnce();

    // Gentle 30s polling (paused automatically when tab is hidden)
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchOnce();
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFetchedAtRef.current > 15_000
      ) {
        void fetchOnce();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      unsubscribe();
      clearWakingTimer();
      if (activeAbort) activeAbort.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled]);

  return { stats, status };
}
