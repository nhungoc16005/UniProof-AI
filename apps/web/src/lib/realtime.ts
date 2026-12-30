import { useEffect } from 'react';
import { API_BASE_URL } from './apiClient';

export type RealtimeEventType =
  | 'CONNECTED'
  | 'HEARTBEAT'
  | 'NOTIFICATION_CREATED'
  | 'ASSESSMENT_SUBMITTED'
  | 'EVIDENCE_UPDATED'
  | 'AI_JOB_UPDATED'
  | 'REVIEW_COMPLETED'
  | 'HANDOFF_UPDATED'
  | 'PUBLICATION_UPDATED'
  | 'APPEAL_UPDATED'
  | 'PROFILE_ISSUE_UPDATED';

export interface RealtimeMessage {
  type: RealtimeEventType;
  payload: Record<string, unknown>;
  timestamp: string;
}

type Listener = (msg: RealtimeMessage) => void;

const listeners = new Set<Listener>();
let abortController: AbortController | null = null;
let reconnectTimer: number | null = null;
let activeSession = 0;

function dispatch(msg: RealtimeMessage) {
  for (const fn of listeners) {
    try {
      fn(msg);
    } catch {
      // ignore listener errors
    }
  }
}

export function disconnectRealtime() {
  activeSession++;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (abortController) {
    abortController.abort();
    abortController = null;
  }
}

export function connectRealtime() {
  disconnectRealtime();
  const token = localStorage.getItem('edupoint_auth_token');
  if (!token) return;

  const sessionId = activeSession;

  const openStream = async () => {
    if (sessionId !== activeSession) return;
    const currentToken = localStorage.getItem('edupoint_auth_token');
    if (!currentToken) return;

    const controller = new AbortController();
    abortController = controller;

    try {
      const response = await fetch(`${API_BASE_URL}/realtime/stream`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${currentToken}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`SSE HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (sessionId === activeSession) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let sepIdx: number;
        while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
          const chunk = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);
          const dataLines = chunk
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim());
          if (dataLines.length === 0) continue;
          try {
            const parsed = JSON.parse(dataLines.join('\n')) as RealtimeMessage;
            if (parsed?.type && parsed.type !== 'HEARTBEAT') {
              dispatch(parsed);
            }
          } catch {
            // ignore malformed frame
          }
        }
      }
    } catch {
      // network error or abort
    }

    if (sessionId === activeSession && localStorage.getItem('edupoint_auth_token')) {
      reconnectTimer = window.setTimeout(() => {
        void openStream();
      }, 3000);
    }
  };

  void openStream();
}

export function subscribeRealtime(
  types: RealtimeEventType[],
  handler: (msg: RealtimeMessage) => void,
): () => void {
  const allowed = new Set(types);
  const wrapped: Listener = (msg) => {
    if (allowed.has(msg.type)) handler(msg);
  };
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}

export function useRealtimeEvents(
  types: RealtimeEventType[],
  onEvent: (msg: RealtimeMessage) => void,
) {
  const typesKey = types.join(',');
  useEffect(() => {
    const list = typesKey ? (typesKey.split(',') as RealtimeEventType[]) : [];
    if (list.length === 0) return;
    return subscribeRealtime(list, onEvent);
  }, [typesKey, onEvent]);
}
