'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  activeAIConnection, ensureAIConnectionState, subscribeAIConnections,
  type StoredAIConnection,
} from '../lib/ai-connections/store';

export type ActiveConnectionStatus = {
  loading: boolean;
  connection: StoredAIConnection | null;
  error: string;
};

export function useActiveAIConnection(): ActiveConnectionStatus & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<ActiveConnectionStatus>({ loading: true, connection: null, error: '' });

  useEffect(() => {
    let active = true;
    const load = () => {
      ensureAIConnectionState().then(
        state => { if (active) setStatus({ loading: false, connection: activeAIConnection(state), error: '' }); },
        reason => { if (active) setStatus({ loading: false, connection: null, error: reason instanceof Error ? reason.message : 'Could not load AI connections.' }); },
      );
    };
    load();
    const unsubscribe = subscribeAIConnections(load);
    return () => { active = false; unsubscribe(); };
  }, [attempt]);

  const reload = useCallback(() => {
    setStatus(current => ({ ...current, loading: true, error: '' }));
    setAttempt(value => value + 1);
  }, []);

  return { ...status, reload };
}
