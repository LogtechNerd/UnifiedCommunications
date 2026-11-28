import type {
  ConnectPayload,
  ConnectorStatus,
  Conversation,
  EnabledPlatforms,
  Message,
  Platform,
  WsEvent,
} from '../shared/types';

const IS_VITE_DEV = typeof window !== 'undefined' && window.location.port === '5173';
const API_BASE = IS_VITE_DEV ? '/api' : 'http://127.0.0.1:3456/api';
const WS_URL = IS_VITE_DEV
  ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
  : 'ws://127.0.0.1:3456/ws';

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
  checkHealth: async (): Promise<boolean> => {
    try {
      const res = await fetch(`${API_BASE}/health`);
      return res.ok;
    } catch {
      return false;
    }
  },

  getConversations: async (includeArchived = false): Promise<Conversation[]> => {
    try {
      return await jsonFetch<Conversation[]>(`/conversations?archived=${includeArchived}`);
    } catch {
      return [];
    }
  },

  updateConversation: (
    id: string,
    patch: Partial<Pick<Conversation, 'isPinned' | 'isMuted' | 'isArchived' | 'unreadCount'>>
  ): Promise<Conversation> =>
    jsonFetch<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteConversation: (conversationId: string): Promise<{ ok: boolean; id: string }> =>
    jsonFetch<{ ok: boolean; id: string }>(`/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    }),

  getMessages: async (conversationId: string): Promise<Message[]> => {
    try {
      return await jsonFetch<Message[]>(`/conversations/${encodeURIComponent(conversationId)}/messages`);
    } catch {
      return [];
    }
  },

  sendMessage: (
    conversationId: string,
    body: string,
    replyTo?: { id: string; senderName: string; body: string }
  ): Promise<Message> =>
    jsonFetch<Message>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body, replyTo }),
    }),

  deleteMessage: (
    messageId: string
  ): Promise<{ ok: boolean; id: string; conversationId: string; remoteDeleted: boolean }> =>
    jsonFetch<{ ok: boolean; id: string; conversationId: string; remoteDeleted: boolean }>(
      `/messages/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' }
    ),

  toggleReaction: (messageId: string, emoji: string): Promise<Message> =>
    jsonFetch<Message>(`/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),

  search: (query: string) =>
    jsonFetch<{ conversations: Conversation[]; messages: Message[] }>(
      `/search?q=${encodeURIComponent(query)}`
    ),

  getConnectors: async (): Promise<ConnectorStatus[]> => {
    try {
      return await jsonFetch<ConnectorStatus[]>('/connectors');
    } catch {
      return [
        { platform: 'whatsapp', state: 'disconnected' },
        { platform: 'telegram', state: 'disconnected' },
        { platform: 'teams', state: 'disconnected' },
        { platform: 'linkedin', state: 'disconnected' },
      ];
    }
  },

  connectPlatform: (platform: Platform, payload?: ConnectPayload) =>
    jsonFetch<ConnectorStatus>(`/connectors/${platform}/connect`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),

  disconnectPlatform: (platform: Platform) =>
    jsonFetch<ConnectorStatus>(`/connectors/${platform}/disconnect`, {
      method: 'POST',
    }),

  getEnabledPlatforms: async (): Promise<{ platforms: EnabledPlatforms; saved: boolean } | null> => {
    try {
      return await jsonFetch<{ platforms: EnabledPlatforms; saved: boolean }>('/settings/platforms');
    } catch {
      return null;
    }
  },

  saveEnabledPlatforms: (
    platforms: EnabledPlatforms
  ): Promise<{ platforms: EnabledPlatforms; saved: boolean }> =>
    jsonFetch<{ platforms: EnabledPlatforms; saved: boolean }>('/settings/platforms', {
      method: 'PUT',
      body: JSON.stringify(platforms),
    }),
};

export function createRealtimeSocket(
  onEvent: (event: WsEvent) => void,
  onOpen?: () => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      onOpen?.();
    };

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
        retryTimer = setTimeout(connect, 3000);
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
