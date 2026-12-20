import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onlineSocket,
  type PublicRoomSummary,
} from '../services/onlineSocket';

export type PublicRoomsStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface UsePublicRoomsResult {
  rooms: PublicRoomSummary[];
  status: PublicRoomsStatus;
  refresh: () => void;
}

const POLL_INTERVAL_MS = 20_000;
const FETCH_TIMEOUT_MS = 10_000;

function isValidPublicRoom(item: unknown): item is PublicRoomSummary {
  if (typeof item !== 'object' || item === null) return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.publicId === 'string' &&
    typeof r.roomName === 'string' &&
    typeof r.hostName === 'string' &&
    typeof r.tag === 'string' &&
    (r.deckType === 'preset' || r.deckType === 'custom') &&
    typeof r.createdAt === 'string'
  );
}

export function usePublicRooms(enabled: boolean): UsePublicRoomsResult {
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [status, setStatus] = useState<PublicRoomsStatus>(
    enabled ? 'loading' : 'idle'
  );
  const activeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef<boolean>(true);
  const hasLoadedRef = useRef<boolean>(false);

  const fetchRooms = useCallback(async () => {
    if (!enabled) return;
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }

    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
    }
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      FETCH_TIMEOUT_MS
    );

    if (!hasLoadedRef.current) {
      setStatus('loading');
    }

    try {
      const res = await fetch(`${onlineSocket.getServerUrl()}/api/rooms`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: unknown = await res.json();
      if (mountedRef.current && Array.isArray(json)) {
        const clean = json.filter(isValidPublicRoom);
        hasLoadedRef.current = true;
        setRooms(clean);
        setStatus('ready');
      }
    } catch {
      if (mountedRef.current && !hasLoadedRef.current) {
        setStatus('unavailable');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
    }
  }, [enabled]);

  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) {
      return () => {
        mountedRef.current = false;
      };
    }

    const unsubscribe = onlineSocket.subscribeRooms((incoming) => {
      if (!mountedRef.current) return;
      hasLoadedRef.current = true;
      setRooms(incoming.filter(isValidPublicRoom));
      setStatus('ready');
    });

    void fetchRooms();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchRooms();
      }
    }, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      unsubscribe();
      window.clearInterval(intervalId);
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
    };
  }, [enabled, fetchRooms]);

  const refresh = useCallback(() => {
    void fetchRooms();
  }, [fetchRooms]);

  return { rooms, status, refresh };
}
