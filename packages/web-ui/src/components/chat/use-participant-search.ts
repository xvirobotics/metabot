/* ============================================================
   use-participant-search.ts — debounced wrapper over
   GET /api/chat/participants/search, shared by the new-chat dialog
   and the participants manager.
   ============================================================ */

import { useEffect, useState } from 'react';
import { chatApi, type ChatParticipantSearchResult } from '../../lib/chat-api';

export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export interface ParticipantSearchClient {
  searchParticipants: typeof chatApi.searchParticipants;
}

export function useParticipantSearch(
  query: string,
  kind?: 'user' | 'agent',
  client: ParticipantSearchClient = chatApi,
): ChatParticipantSearchResult[] {
  const debounced = useDebouncedValue(query);
  const [results, setResults] = useState<ChatParticipantSearchResult[]>([]);
  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) {
      setResults([]);
      return undefined;
    }
    let live = true;
    client
      .searchParticipants(q)
      .then(({ participants }) => {
        if (!live) return;
        setResults(kind ? participants.filter((p) => p.kind === kind) : participants);
      })
      .catch(() => {
        if (live) setResults([]);
      });
    return () => {
      live = false;
    };
  }, [debounced, kind, client]);
  return results;
}
