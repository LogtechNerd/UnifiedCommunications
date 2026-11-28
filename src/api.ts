import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform, WsEvent } from '../shared/types';
import { FALLBACK_CONVERSATIONS, FALLBACK_MESSAGES } from './demoFallback';

const IS_VITE_DEV = typeof window !== 'undefined' && window.location.port === '5173';
const API_BASE = IS_VITE_DEV ? '/api' : 'http://127.0.0.1:3456/api';
const WS_URL = IS_VITE_DEV
  ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
  : 'ws://127.0.0.1:3456/ws';

let fallbackConversations = [...FALLBACK_CONVERSATIONS];
const fallbackMessages: Record<string, Message[]> = Object.fromEntries(
  Object.entries(FALLBACK_MESSAGES).map(([k, v]) => [k, [...v]])
);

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
      return fallbackConversations.filter((c) => includeArchived || !c.isArchived);
    }
  },

  updateConversation: async (
    id: string,
    patch: Partial<Pick<Conversation, 'isPinned' | 'isMuted' | 'isArchived' | 'unreadCount'>>
  ): Promise<Conversation> => {
    try {
      return await jsonFetch<Conversation>(`/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    } catch {
      fallbackConversations = fallbackConversations.map((c) => (c.id === id ? { ...c, ...patch } : c));
      return fallbackConversations.find((c) => c.id === id)!;
    }
  },

  getMessages: async (conversationId: string): Promise<Message[]> => {
    try {
      return await jsonFetch<Message[]>(`/conversations/${encodeURIComponent(conversationId)}/messages`);
    } catch {
      return fallbackMessages[conversationId] || [];
    }
  },

  sendMessage: async (
    conversationId: string,
    body: string,
    replyTo?: { id: string; senderName: string; body: string }
  ): Promise<Message> => {
    try {
      return await jsonFetch<Message>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body, replyTo }),
      });
    } catch {
      const conv = fallbackConversations.find((c) => c.id === conversationId);
      const msg: Message = {
        id: `local-${Date.now()}`,
        conversationId,
        platform: conv?.platform || 'whatsapp',
        senderId: 'me',
        senderName: 'You',
        isMe: true,
        body,
        timestamp: new Date().toISOString(),
        status: 'read',
        replyTo,
        reactions: [],
      };
      fallbackMessages[conversationId] = [...(fallbackMessages[conversationId] || []), msg];
      return msg;
    }
  },

  toggleReaction: async (messageId: string, emoji: string): Promise<Message> => {
    return jsonFetch<Message>(`/messages/${encodeURIComponent(messageId)}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  },

  search: (query: string) =>
    jsonFetch<{ conversations: Conversation[]; messages: Message[] }>(
      `/search?q=${encodeURIComponent(query)}`
    ),

  getConnectors: async (): Promise<ConnectorStatus[]> => {
    try {
      return await jsonFetch<ConnectorStatus[]>('/connectors');
    } catch {
      return [
        { platform: 'whatsapp', state: 'disconnected', demoMode: true },
        { platform: 'telegram', state: 'disconnected', demoMode: true },
        { platform: 'teams', state: 'disconnected', demoMode: true },
        { platform: 'linkedin', state: 'disconnected', demoMode: true },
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
};

export function createRealtimeSocket(onEvent: (event: WsEvent) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(WS_URL);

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
