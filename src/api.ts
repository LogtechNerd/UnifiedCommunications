import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform, WsEvent } from '../shared/types';

const API_BASE = '/api';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getConversations: (includeArchived = false) =>
    jsonFetch<Conversation[]>(`/conversations?archived=${includeArchived}`),

  updateConversation: (
    id: string,
    patch: Partial<Pick<Conversation, 'isPinned' | 'isMuted' | 'isArchived' | 'unreadCount'>>
  ) =>
    jsonFetch<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getMessages: (conversationId: string) =>
    jsonFetch<Message[]>(`/conversations/${encodeURIComponent(conversationId)}/messages`),

  sendMessage: (
    conversationId: string,
    body: string,
    replyTo?: { id: string; senderName: string; body: string }
  ) =>
    jsonFetch<Message>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body, replyTo }),
    }),

  toggleReaction: (messageId: string, emoji: string) =>
    jsonFetch<Message>(`/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),

  search: (query: string) =>
    jsonFetch<{ conversations: Conversation[]; messages: Message[] }>(
      `/search?q=${encodeURIComponent(query)}`
    ),

  getConnectors: () => jsonFetch<ConnectorStatus[]>('/connectors'),

  connectPlatform: (platform: Platform, payload?: ConnectPayload) =>
    jsonFetch<ConnectorStatus>(`/connectors/${platform}/connect`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  disconnectPlatform: (platform: Platform) =>
    jsonFetch<ConnectorStatus>(`/connectors/${platform}/disconnect`, {
      method: 'POST',
    }),
};

export function createRealtimeSocket(onEvent: (event: WsEvent) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data) as WsEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onclose = () => {
      if (!closed) {
        retryTimer = setTimeout(connect, 2000);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    ws?.close();
  };
}
