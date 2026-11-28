import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ConnectPayload, ConnectorStatus, Conversation, Message, Platform, WsEvent } from '../shared/types';
import { api, createRealtimeSocket } from './api';
import { SidebarRail } from './components/SidebarRail';
import { ConversationList, type ListFilter } from './components/ConversationList';
import { ChatPane } from './components/ChatPane';
import { ContactDrawer } from './components/ContactDrawer';
import { ConnectionsModal } from './components/ConnectionsModal';
import { CommandPalette } from './components/CommandPalette';

const DEFAULT_CONNECTORS: Record<Platform, ConnectorStatus> = {
  whatsapp: { platform: 'whatsapp', state: 'disconnected', demoMode: true },
  telegram: { platform: 'telegram', state: 'disconnected', demoMode: true },
  teams: { platform: 'teams', state: 'disconnected', demoMode: true },
  linkedin: { platform: 'linkedin', state: 'disconnected', demoMode: true },
};

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('relay-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [typingByConv, setTypingByConv] = useState<Record<string, string | null>>({});
  const [connectors, setConnectors] = useState<Record<Platform, ConnectorStatus>>(DEFAULT_CONNECTORS);

  const [activePlatform, setActivePlatform] = useState<Platform | 'all'>('all');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDrawer, setShowDrawer] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const [showPalette, setShowPalette] = useState(false);

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('relay-theme', theme);
  }, [theme]);

  // Global ⌘K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowPalette((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initial load
  useEffect(() => {
    void (async () => {
      try {
        const [convs, statuses] = await Promise.all([api.getConversations(), api.getConnectors()]);
        setConversations(convs);
        if (convs.length > 0) {
          setSelectedId(convs[0].id);
        }
        const map = { ...DEFAULT_CONNECTORS };
        for (const s of statuses) map[s.platform] = s;
        setConnectors(map);
      } catch (err) {
        console.error('Failed to load initial data:', err);
      }
    })();
  }, []);

  // Load messages whenever selected conversation changes
  useEffect(() => {
    if (!selectedId) return;
    void (async () => {
      try {
        const msgs = await api.getMessages(selectedId);
        setMessagesByConv((prev) => ({ ...prev, [selectedId]: msgs }));
      } catch (err) {
        console.error('Failed to load messages:', err);
      }
    })();
  }, [selectedId]);

  // Real-time WebSocket subscription
  useEffect(() => {
    const disconnect = createRealtimeSocket((event: WsEvent) => {
      if (event.type === 'message:new') {
        const msg = event.payload;
        setMessagesByConv((prev) => {
          const existing = prev[msg.conversationId] || [];
          if (existing.some((m) => m.id === msg.id)) return prev;
          return { ...prev, [msg.conversationId]: [...existing, msg] };
        });
      } else if (event.type === 'message:updated') {
        const msg = event.payload;
        setMessagesByConv((prev) => {
          const existing = prev[msg.conversationId] || [];
          return {
            ...prev,
            [msg.conversationId]: existing.map((m) => (m.id === msg.id ? msg : m)),
          };
        });
      } else if (event.type === 'conversation:updated') {
        const updated = event.payload;
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === updated.id);
          const next = exists
            ? prev.map((c) => (c.id === updated.id ? updated : c))
            : [updated, ...prev];
          return next
            .filter((c) => !c.isArchived)
            .sort((a, b) => {
              if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
              return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
            });
        });
      } else if (event.type === 'connector:status') {
        const status = event.payload;
        setConnectors((prev) => ({ ...prev, [status.platform]: status }));
      } else if (event.type === 'typing') {
        const { conversationId, senderName, isTyping } = event.payload;
        setTypingByConv((prev) => ({ ...prev, [conversationId]: isTyping ? senderName : null }));
      }
    });
    return disconnect;
  }, []);

  const handleSelectConversation = useCallback(async (conv: Conversation) => {
    setSelectedId(conv.id);
    if (conv.unreadCount > 0) {
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c)));
      try {
        await api.updateConversation(conv.id, { unreadCount: 0 });
      } catch {
        // Ignore
      }
    }
  }, []);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const visibleConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (activePlatform !== 'all' && c.platform !== activePlatform) return false;
      if (listFilter === 'unread' && c.unreadCount === 0) return false;
      if (listFilter === 'pinned' && !c.isPinned) return false;
      if (q) {
        const hit =
          c.title.toLowerCase().includes(q) ||
          (c.subtitle || '').toLowerCase().includes(q) ||
          c.lastMessagePreview.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [conversations, activePlatform, listFilter, searchQuery]);

  const unreadByPlatform = useMemo(() => {
    const counts: Record<Platform | 'all', number> = {
      all: 0,
      whatsapp: 0,
      telegram: 0,
      teams: 0,
      linkedin: 0,
    };
    for (const c of conversations) {
      counts.all += c.unreadCount;
      counts[c.platform] += c.unreadCount;
    }
    return counts;
  }, [conversations]);

  const handleSendMessage = async (
    body: string,
    replyTo?: { id: string; senderName: string; body: string }
  ) => {
    if (!selectedConversation) return;
    await api.sendMessage(selectedConversation.id, body, replyTo);
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    try {
      await api.toggleReaction(messageId, emoji);
    } catch {
      // Ignore
    }
  };

  const handleTogglePin = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isPinned: !selectedConversation.isPinned });
  };

  const handleToggleMute = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isMuted: !selectedConversation.isMuted });
  };

  const handleArchive = async () => {
    if (!selectedConversation) return;
    await api.updateConversation(selectedConversation.id, { isArchived: true });
    setSelectedId(null);
    setShowDrawer(false);
  };

  const handleRefreshConnectors = useCallback(async () => {
    try {
      const statuses = await api.getConnectors();
      const map = { ...DEFAULT_CONNECTORS };
      for (const s of statuses) map[s.platform] = s;
      setConnectors(map);
    } catch {
      // Ignore
    }
  }, []);

  const handleConnect = async (platform: Platform, payload?: ConnectPayload) => {
    const status = await api.connectPlatform(platform, payload);
    setConnectors((prev) => ({ ...prev, [platform]: status }));
  };

  const handleDisconnect = async (platform: Platform) => {
    const status = await api.disconnectPlatform(platform);
    setConnectors((prev) => ({ ...prev, [platform]: status }));
  };

  return (
    <div className="app-shell">
      <SidebarRail
        activePlatform={activePlatform}
        onSelectPlatform={setActivePlatform}
        unreadByPlatform={unreadByPlatform}
        connectors={connectors}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenConnections={() => setShowConnections(true)}
        onOpenPalette={() => setShowPalette(true)}
      />

      <ConversationList
        conversations={visibleConversations}
        selectedId={selectedId}
        activePlatform={activePlatform}
        filter={listFilter}
        searchQuery={searchQuery}
        onSelect={(c) => void handleSelectConversation(c)}
        onFilterChange={setListFilter}
        onSearchChange={setSearchQuery}
        onOpenConnections={() => setShowConnections(true)}
      />

      <ChatPane
        conversation={selectedConversation}
        messages={selectedId ? messagesByConv[selectedId] || [] : []}
        typingSender={selectedId ? typingByConv[selectedId] || null : null}
        showDrawer={showDrawer}
        onToggleDrawer={() => setShowDrawer((v) => !v)}
        onTogglePin={() => void handleTogglePin()}
        onSendMessage={handleSendMessage}
        onToggleReaction={(id, emoji) => void handleToggleReaction(id, emoji)}
      />

      {showDrawer && selectedConversation && (
        <ContactDrawer
          conversation={selectedConversation}
          onTogglePin={() => void handleTogglePin()}
          onToggleMute={() => void handleToggleMute()}
          onArchive={() => void handleArchive()}
        />
      )}

      {showConnections && (
        <ConnectionsModal
          connectors={connectors}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onRefreshConnectors={handleRefreshConnectors}
          onClose={() => setShowConnections(false)}
        />
      )}

      {showPalette && (
        <CommandPalette
          conversations={conversations}
          theme={theme}
          onSelectConversation={(c) => void handleSelectConversation(c)}
          onOpenConnections={() => setShowConnections(true)}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onClose={() => setShowPalette(false)}
        />
      )}
    </div>
  );
}

export default App;
